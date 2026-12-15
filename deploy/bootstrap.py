#!/usr/bin/env python3
"""Compound Light fresh-host bootstrap (disposable testnet only).

Runs in the BACKGROUND behind the HTTP server: entrypoint.sh binds
0.0.0.0:$PORT first, then this script does the slow work (node configs,
faucet claims, fnn startup, channel opening) while publishing progress
to run/bootstrap-status.json, which /api/health reports. Every stage
logs a timestamped line to stdout so host logs (Render) show exactly
where bootstrap is, and every network step has a timeout plus retries
with backoff instead of hanging silently.

Modes:
  run       setup -> faucet -> start nodes -> channel -> supervise
  setup     configs + keys + faucet only (back compat)
  channels  wait for RPC + open channel only (nodes already running)

Env knobs: FAUCET_ATTEMPTS (5), FAUCET_TIMEOUT_S (20),
NODE_RPC_TIMEOUT_S (180), CHANNEL_DEADLINE_S (1500, then slow retry),
FORCE_FAUCET=1 to re-claim even when nodes/ already exists.
"""
import json, os, re, signal, subprocess, sys, time, urllib.request
from datetime import datetime, timezone

ROOT = os.path.join(os.path.dirname(__file__), "..")
os.chdir(ROOT)
# Slim two-node live architecture (512 MB hosts): hub + one residents
# node carrying three flat accounts, each with its own hold and ticks.
NODES = {"hub": (int(os.environ.get("HUB_RPC_PORT", 8227)),
                 int(os.environ.get("HUB_P2P_PORT", 8228))),
         "residents": (int(os.environ.get("RESIDENTS_RPC_PORT", 8237)),
                       int(os.environ.get("RESIDENTS_P2P_PORT", 8238)))}
CKB_RPC = os.environ.get("CKB_RPC_URL", "https://testnet.ckbapp.dev/")
STATUS_PATH = os.environ.get("BOOTSTRAP_STATUS_PATH", "run/bootstrap-status.json")
sys.path.insert(0, "scripts")

STARTED = time.time()
_status_extra = {}


def log(stage, msg):
    print(f"[bootstrap {datetime.now(timezone.utc).strftime('%H:%M:%S')}Z "
          f"+{time.time() - STARTED:6.1f}s {stage}] {msg}", flush=True)


def status(stage, detail, **extra):
    """Publish bootstrap progress for /api/health (atomic replace)."""
    _status_extra.update(extra)
    payload = {"stage": stage, "detail": detail,
               "started_at": datetime.fromtimestamp(STARTED, timezone.utc).isoformat(),
               "updated_at": datetime.now(timezone.utc).isoformat(),
               "elapsed_s": round(time.time() - STARTED, 1), **_status_extra}
    try:
        os.makedirs(os.path.dirname(STATUS_PATH) or ".", exist_ok=True)
        tmp = STATUS_PATH + ".tmp"
        with open(tmp, "w") as f:
            json.dump(payload, f)
        os.replace(tmp, STATUS_PATH)
    except Exception as e:  # status is advisory; never kill bootstrap
        log(stage, f"status write failed: {e}")
    log(stage, detail)


def setup_configs():
    """Node configs + keys. Returns (info, created)."""
    if os.path.exists("nodes/nodes.json"):
        info = json.load(open("nodes/nodes.json"))
        # tolerate an older nodes.json missing a node entry
        if all(n in info for n in NODES):
            status("setup", "nodes.json exists, configs kept")
            return info, False
        log("setup", "nodes.json incomplete, regenerating")
    base = open("fnn/config/testnet/config.yml").read()
    info = {}
    for name, (rpc, p2p) in NODES.items():
        os.makedirs(f"nodes/{name}", exist_ok=True)
        s = base.replace('listening_addr: "/ip4/0.0.0.0/tcp/8228"',
                         f'listening_addr: "/ip4/127.0.0.1/tcp/{p2p}"')
        s = re.sub(r'bootnode_addrs:\n(?:.*\n)*?  announce_listening_addr: true',
                   'bootnode_addrs: []\n  announce_listening_addr: false', s, count=1)
        s = s.replace('announce_listening_addr: false',
            'announce_listening_addr: false\n'
            '  sync_network_graph: false\n'
            '  auto_announce_node: false\n'
            '  min_outbound_peers: 0\n'
            '  max_inbound_peers: 2\n'
            '  gossip_network_maintenance_interval_ms: 3600000\n'
            '  gossip_store_maintenance_interval_ms: 3600000\n'
            '  watchtower_check_interval_seconds: 3600')
        s = s.replace('listening_addr: "127.0.0.1:8227"', f'listening_addr: "127.0.0.1:{rpc}"')
        s = s.replace('rpc_url: "https://testnet.ckbapp.dev/"', f'rpc_url: "{CKB_RPC}"')
        open(f"nodes/{name}/config.yml", "w").write(s)
        out = subprocess.check_output(
            ["python3", "scripts/ckbkey.py", f"nodes/{name}"], timeout=60).decode()
        info[name] = {"rpc": rpc, "p2p": p2p, **json.loads(out)}
        log("setup", f"{name} config + key ready (rpc {rpc}, p2p {p2p})")
    json.dump(info, open("nodes/nodes.json", "w"), indent=2)
    status("setup", "node configs and keys created")
    return info, True


def faucet_claim(name, address):
    """One faucet claim with timeout + exponential backoff. Non-fatal:
    a claim that landed earlier still funds the channel open retries."""
    attempts = int(os.environ.get("FAUCET_ATTEMPTS", 5))
    timeout = float(os.environ.get("FAUCET_TIMEOUT_S", 20))
    body = json.dumps({"claim_event": {"amount": "10000",
                       "address_hash": address}}).encode()
    for attempt in range(1, attempts + 1):
        req = urllib.request.Request(
            "https://faucet-api.nervos.org/claim_events", data=body,
            headers={"content-type": "application/json",
                     "user-agent": "Mozilla/5.0 (X11; Linux x86_64) compound-light-bootstrap"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                log("faucet", f"{name} claim ok http {r.status} "
                              f"(attempt {attempt}/{attempts})")
                return True
        except Exception as e:
            wait = min(5 * 2 ** (attempt - 1), 40)
            log("faucet", f"{name} attempt {attempt}/{attempts} failed: {e}"
                          + (f"; retry in {wait}s" if attempt < attempts else ""))
            if attempt < attempts:
                status("faucet", f"claiming testnet CKB for {name} "
                                 f"(attempt {attempt + 1}/{attempts})")
                time.sleep(wait)
    log("faucet", f"{name} claim exhausted retries; channel open will "
                  "keep retrying and re-claim if funding is short")
    return False


def faucet_stage(info):
    status("faucet", "claiming testnet CKB from faucet for hub + residents")
    ok = {name: faucet_claim(name, n["address"]) for name, n in info.items()}
    status("faucet", f"faucet claims done: {ok}", faucet=ok)
    return ok


def rpc_up(name):
    from fiberrpc import rpc
    try:
        rpc(name, "node_info", timeout=3)
        return True
    except Exception:
        return False


def start_or_adopt(name):
    """Start fnn, or adopt an already-running node (bootstrap restart
    after a crash must not spawn a duplicate against the store LOCK).
    Returns a Popen, or None for an adopted node we do not own."""
    if rpc_up(name):
        log("nodes", f"{name} RPC already up, adopting running node")
        return None
    return start_node(name)


def start_node(name):
    os.makedirs("run", exist_ok=True)
    logf = open(f"run/{name}.log", "ab")
    proc = subprocess.Popen(
        ["./fnn/fnn", "-d", f"nodes/{name}", "-c", f"nodes/{name}/config.yml"],
        stdout=logf, stderr=subprocess.STDOUT)
    log("nodes", f"{name} fnn started pid {proc.pid} (log run/{name}.log)")
    return proc


def wait_rpc(name, proc=None, timeout=None):
    from fiberrpc import rpc
    timeout = timeout or float(os.environ.get("NODE_RPC_TIMEOUT_S", 180))
    deadline = time.time() + timeout
    while time.time() < deadline:
        if proc is not None and proc.poll() is not None:
            tail = ""
            try:
                raw = open(f"run/{name}.log", "rb").read()[-2000:].decode(errors="ignore")
                raw = re.sub(r"\x1b\[[0-9;]*m", "", raw)
                lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
                tail = " | ".join(lines[-3:])[-400:]
            except Exception:
                pass
            raise RuntimeError(f"{name} fnn exited rc={proc.returncode}; log tail: {tail}")
        try:
            info = rpc(name, "node_info", timeout=3)
            log("nodes", f"{name} RPC up")
            return info
        except Exception:
            time.sleep(2)
    raise TimeoutError(f"{name} RPC not up within {timeout:.0f}s")


def channels_stage():
    """Peer residents to hub and open the 2000 CKB channel. Retries
    until ChannelReady; after CHANNEL_DEADLINE_S it reports failed in
    health but keeps slow-retrying so a late faucet confirmation still
    self-heals without a redeploy."""
    from fiberrpc import rpc, hx, unhx
    CKB = 100_000_000
    hub = rpc("hub", "node_info", timeout=10)
    deadline = time.time() + float(os.environ.get("CHANNEL_DEADLINE_S", 1500))
    status("channel", "waiting for residents channel to hub (2000 CKB)")
    last_open = last_connect = last_heartbeat = last_refaucet = 0.0
    open_failures = 0
    while True:
        now = time.time()
        slow = now > deadline
        try:
            chans = rpc("residents", "list_channels", [{}], timeout=10)["channels"]
        except Exception as e:
            log("channel", f"list_channels failed: {e}; retry in 10s")
            time.sleep(10)
            continue
        states = [c["state"]["state_name"] for c in chans]
        if "ChannelReady" in states:
            ready = [c for c in chans if c["state"]["state_name"] == "ChannelReady"][0]
            status("ready", "channel ready, live sessions open",
                   channel_id=ready.get("channel_id"),
                   residents_local_ckb=unhx(ready["local_balance"]) / CKB)
            return
        if now - last_heartbeat > 30:
            last_heartbeat = now
            status("channel-timeout" if slow else "channel",
                   f"channel states {states or 'none yet'}"
                   + ("; deadline passed, slow retry continues" if slow else
                      "; waiting on faucet confirmation / funding tx"))
        # (re)connect peer: needed before first open and to reestablish
        # an existing channel after a node restart.
        if now - last_connect > 60:
            last_connect = now
            try:
                rpc("residents", "connect_peer",
                    [{"pubkey": hub["pubkey"],
                      "address": f"/ip4/127.0.0.1/tcp/{NODES['hub'][1]}"}], timeout=15)
                log("channel", "residents connected to hub peer")
                time.sleep(5)  # peer Init handshake before open_channel
            except Exception as e:
                log("channel", f"connect_peer: {e}")
        if not chans and now - last_open > (300 if slow else 60):
            last_open = now
            try:
                r = rpc("residents", "open_channel",
                        [{"pubkey": hub["pubkey"],
                          "funding_amount": hx(2000 * CKB), "public": False}],
                        timeout=30)
                log("channel", f"open_channel submitted: {r}")
                open_failures = 0
            except Exception as e:
                open_failures += 1
                log("channel", f"open_channel attempt failed "
                               f"({open_failures} in a row): {e}")
                # Funding short (faucet claim failed or already spent):
                # re-claim at most every 5 minutes.
                if open_failures >= 3 and now - last_refaucet > 300:
                    last_refaucet = now
                    info = json.load(open("nodes/nodes.json"))
                    status("faucet", "channel funding short, re-claiming faucet")
                    faucet_stage(info)
                    status("channel", "faucet re-claimed, resuming channel open")
        time.sleep(10)


def supervise(procs):
    """Keep fnn nodes alive after ready; restart a dead node and let
    channels_stage reestablish the channel."""
    restarts = {n: 0 for n in procs}
    while True:
        time.sleep(5)
        for name, proc in list(procs.items()):
            if proc is None:  # adopted node: watch RPC instead of pid
                if rpc_up(name):
                    continue
                rc = "adopted node RPC down"
            elif proc.poll() is None:
                continue
            else:
                rc = f"rc={proc.returncode}"
            restarts[name] += 1
            status("degraded", f"{name} fnn exited {rc}, "
                               f"restart {restarts[name]}")
            time.sleep(min(5 * restarts[name], 60))
            procs[name] = start_node(name)
            try:
                wait_rpc(name, procs[name])
                channels_stage()
            except Exception as e:
                status("degraded", f"{name} restart not ready yet: {e}")


def run():
    status("starting", "bootstrap started behind HTTP server")
    info, created = setup_configs()
    if created or os.environ.get("FORCE_FAUCET") == "1":
        faucet_stage(info)
    else:
        log("faucet", "existing nodes kept, faucet claim skipped "
                      "(channel stage re-claims if funding is short)")
    status("nodes", "starting fnn nodes hub + residents")
    procs = {name: start_or_adopt(name) for name in NODES}

    def stop(signum, _frame):
        log("nodes", f"signal {signum}, stopping fnn nodes")
        for p in procs.values():
            if p is not None and p.poll() is None:
                p.terminate()
        sys.exit(0)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)

    for name in NODES:
        wait_rpc(name, procs[name])
    channels_stage()
    supervise(procs)


def setup():
    info, _created = setup_configs()
    faucet_stage(info)


def channels():
    for n in NODES:
        wait_rpc(n)
    channels_stage()


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "run"
    try:
        {"run": run, "setup": setup, "channels": channels}[mode]()
    except Exception as e:
        status("failed", f"bootstrap {mode} failed: {e}")
        raise
