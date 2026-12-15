#!/usr/bin/env python3
import os, re, subprocess, json
os.chdir(os.path.join(os.path.dirname(__file__), ".."))
nodes = {"hub": (8227, 8228), "flat-a": (8237, 8238),
         "flat-b": (8247, 8248), "flat-c": (8257, 8258)}
base = open("fnn/config/testnet/config.yml").read()
info = {}
for name, (rpc, p2p) in nodes.items():
    os.makedirs(f"nodes/{name}", exist_ok=True)
    s = base.replace('listening_addr: "/ip4/0.0.0.0/tcp/8228"',
                     f'listening_addr: "/ip4/127.0.0.1/tcp/{p2p}"')
    s = re.sub(r'bootnode_addrs:\n(?:.*\n)*?  announce_listening_addr: true',
               'bootnode_addrs: []\n  announce_listening_addr: false', s, count=1)
    s = s.replace('listening_addr: "127.0.0.1:8227"', f'listening_addr: "127.0.0.1:{rpc}"')
    s = s.replace('rpc_url: "https://testnet.ckbapp.dev/"', 'rpc_url: "http://127.0.0.1:8115"')
    open(f"nodes/{name}/config.yml", "w").write(s)
    out = subprocess.check_output(["python3", "scripts/ckbkey.py", f"nodes/{name}"]).decode()
    info[name] = {"rpc": rpc, "p2p": p2p, **json.loads(out)}
json.dump(info, open("nodes/nodes.json", "w"), indent=2)
print(json.dumps(info, indent=2))
