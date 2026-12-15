#!/usr/bin/env python3
import os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from fiberrpc import rpc, hx, unhx
CKB = 100_000_000
hub = rpc("hub", "node_info")
for flat in ["flat-a", "flat-c"]:
    chans = rpc(flat, "list_channels", [{}])["channels"]
    if any(c["state"]["state_name"] == "ChannelReady" for c in chans):
        print(flat, "already ready", flush=True); continue
    # ensure peered
    try:
        rpc(flat, "connect_peer", [{"pubkey": hub["pubkey"], "address": "/ip4/127.0.0.1/tcp/8228"}])
    except Exception as e:
        print(flat, "connect", e)
    r = rpc(flat, "open_channel", [{"pubkey": hub["pubkey"],
                                    "funding_amount": hx(2000 * CKB), "public": False}])
    print(flat, "open ->", r, flush=True)
    for i in range(60):
        chans = rpc(flat, "list_channels", [{}])["channels"]
        states = [(c["state"]["state_name"], unhx(c["local_balance"]) / CKB) for c in chans]
        print(flat, i, states, flush=True)
        if states and states[0][0] == "ChannelReady":
            break
        if not states and i > 3:
            print(flat, "channel vanished, will retry once", flush=True)
            break
        time.sleep(10)
print("done")
