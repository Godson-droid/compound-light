#!/usr/bin/env python3
"""Fiber JSON-RPC helper for Compound Light nodes."""
import json, os, time, urllib.request

NODES = {"hub": int(os.environ.get("HUB_RPC_PORT", 8227)),
         "residents": int(os.environ.get("RESIDENTS_RPC_PORT", 8237)),
         "flat-a": 8237, "flat-b": 8247, "flat-c": 8257}
os.environ.setdefault("no_proxy", "127.0.0.1,localhost")

def rpc(node, method, params=None, timeout=30):
    body = json.dumps({"id": 1, "jsonrpc": "2.0", "method": method,
                       "params": params or []}).encode()
    req = urllib.request.Request(f"http://127.0.0.1:{NODES[node]}", data=body,
                                 headers={"content-type": "application/json"})
    # bypass proxy env for localhost
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(req, timeout=timeout) as r:
        out = json.loads(r.read())
    if "error" in out:
        raise RuntimeError(f"{node} {method}: {out['error']}")
    return out["result"]

def wait_node(node, tries=60):
    for _ in range(tries):
        try:
            return rpc(node, "node_info", timeout=5)
        except Exception:
            time.sleep(2)
    raise RuntimeError(f"{node} RPC never came up")

def hx(n): return hex(int(n))
def unhx(s): return int(s, 16) if isinstance(s, str) else s
