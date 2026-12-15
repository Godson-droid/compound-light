#!/usr/bin/env python3
"""Compound Light fresh-host bootstrap (disposable testnet only).
setup:    node configs + keys + faucet claims (idempotent)
channels: wait RPC, peer flats to hub, open 2000 CKB channels, wait ready
"""
import json, os, re, subprocess, sys, time, urllib.request
ROOT = os.path.join(os.path.dirname(__file__), "..")
os.chdir(ROOT)
# Slim two-node live architecture (512 MB hosts): hub + one residents
# node carrying three flat accounts, each with its own hold and ticks.
NODES = {"hub": (int(os.environ.get("HUB_RPC_PORT", 8227)),
                 int(os.environ.get("HUB_P2P_PORT", 8228))),
         "residents": (int(os.environ.get("RESIDENTS_RPC_PORT", 8237)),
                       int(os.environ.get("RESIDENTS_P2P_PORT", 8238)))}
CKB_RPC = os.environ.get("CKB_RPC_URL", "https://testnet.ckbapp.dev/")
sys.path.insert(0, "scripts")

def setup():
    if os.path.exists("nodes/nodes.json"):
        print("nodes.json exists, setup skipped", flush=True); return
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
        out = subprocess.check_output(["python3", "scripts/ckbkey.py", f"nodes/{name}"]).decode()
        info[name] = {"rpc": rpc, "p2p": p2p, **json.loads(out)}
    json.dump(info, open("nodes/nodes.json", "w"), indent=2)
    for name, n in info.items():
        body = json.dumps({"claim_event": {"amount": "10000",
                           "address_hash": n["address"]}}).encode()
        req = urllib.request.Request("https://faucet-api.nervos.org/claim_events",
            data=body, headers={"content-type": "application/json",
                     "user-agent": "Mozilla/5.0 (X11; Linux x86_64) compound-light-bootstrap"})
        for attempt in range(4):
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    print("faucet", name, r.status, r.read()[:200], flush=True)
                break
            except Exception as e:
                print("faucet", name, "attempt", attempt, "FAILED", e, flush=True)
                time.sleep(10)
        time.sleep(2)

def channels():
    from fiberrpc import rpc, wait_node, hx
    CKB = 100_000_000
    for n in NODES: wait_node(n, tries=90)
    hub = rpc("hub", "node_info")
    deadline = time.time() + 20 * 60
    for flat in ["residents"]:
        last_open = 0
        while time.time() < deadline:
            chans = rpc(flat, "list_channels", [{}])["channels"]
            if any(c["state"]["state_name"] == "ChannelReady" for c in chans):
                print(flat, "channel ready", flush=True); break
            if chans:
                print(flat, "channel pending", [c["state"]["state_name"] for c in chans], flush=True)
            elif time.time() - last_open > 180:
                last_open = time.time()
                try:
                    rpc(flat, "connect_peer", [{"pubkey": hub["pubkey"],
                        "address": f"/ip4/127.0.0.1/tcp/{NODES['hub'][1]}"}])
                except Exception: pass
                time.sleep(5)  # peer Init handshake before open_channel
                try:
                    r = rpc(flat, "open_channel", [{"pubkey": hub["pubkey"],
                        "funding_amount": hx(2000 * CKB), "public": False}])
                    print(flat, "open_channel", r, flush=True)
                except Exception as e:
                    print(flat, "open_channel retry (faucet confirming?):", e, flush=True)
                    last_open = 0
            time.sleep(15)
        else:
            print(flat, "CHANNEL TIMEOUT", flush=True)
    print("bootstrap channels done", flush=True)

if __name__ == "__main__":
    {"setup": setup, "channels": channels}[sys.argv[1]]()
