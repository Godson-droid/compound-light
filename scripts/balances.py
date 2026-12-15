#!/usr/bin/env python3
import json, os
import requests
os.chdir(os.path.join(os.path.dirname(__file__), ".."))
nodes = json.load(open("nodes/nodes.json"))
SIGHASH = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8"
s = requests.Session()
def balance(lock_args):
    total, cursor = 0, None
    while True:
        params = [{"script": {"code_hash": SIGHASH, "hash_type": "type", "args": lock_args},
                   "script_type": "lock", "script_search_mode": "exact"}, "asc", "0x64"]
        if cursor: params.append(cursor)
        r = s.post("https://testnet.ckbapp.dev/", json={
            "id": 1, "jsonrpc": "2.0", "method": "get_cells", "params": params}, timeout=60)
        res = r.json()["result"]
        for o in res["objects"]:
            total += int(o["output"]["capacity"], 16)
        if len(res["objects"]) < 100: break
        cursor = res["last_cursor"]
    return total
if __name__ == "__main__":
    for name, n in nodes.items():
        print(name, balance(n["lock_args"]) / 1e8, "CKB")
