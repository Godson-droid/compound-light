#!/usr/bin/env python3
import json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from fiberrpc import rpc, hx, unhx

CKB = 100_000_000
hub = rpc("hub", "node_info")
for flat in ["flat-a", "flat-b", "flat-c"]:
    chans = rpc(flat, "list_channels", [{}])["channels"]
    if any(c["state"]["state_name"] == "ChannelReady" for c in chans):
        print(flat, "already ready"); continue
    r = rpc(flat, "open_channel", [{"pubkey": hub["pubkey"],
                                    "funding_amount": hx(2000 * CKB), "public": False}])
    print(flat, "open ->", r, flush=True)

for i in range(60):
    states = {}
    for flat in ["flat-a", "flat-b", "flat-c"]:
        chans = rpc(flat, "list_channels", [{}])["channels"]
        states[flat] = [(c["state"]["state_name"], unhx(c["local_balance"]) / CKB,
                         unhx(c["remote_balance"]) / CKB) for c in chans]
    print(i, states, flush=True)
    if all(s and s[0][0] == "ChannelReady" for s in states.values()):
        break
    time.sleep(10)
