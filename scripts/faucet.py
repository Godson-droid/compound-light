#!/usr/bin/env python3
import json, os, time
import requests
os.chdir(os.path.join(os.path.dirname(__file__), ".."))
nodes = json.load(open("nodes/nodes.json"))
s = requests.Session()
for name, n in nodes.items():
    payload = {"claim_event": {
        "amount": "10000", "address_hash": n["address"]}}
    r = s.post("https://faucet-api.nervos.org/claim_events", json=payload, timeout=60)
    print(name, r.status_code, r.text[:400], flush=True)
    time.sleep(2)
