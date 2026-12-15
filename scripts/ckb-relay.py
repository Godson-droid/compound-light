#!/usr/bin/env python3
"""Local relay: fnn -> 127.0.0.1:8115 -> CKB testnet RPC via egress proxy.
fnn's HTTP client ignores proxy env vars and direct egress is intercepted in
this sandbox, so this relay forwards JSON-RPC with requests (proxy aware)."""
import os, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import requests

UPSTREAM = os.environ.get("CKB_UPSTREAM", "https://testnet.ckbapp.dev/")
PORT = int(os.environ.get("RELAY_PORT", "8115"))
session = requests.Session()

class H(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        try:
            r = session.post(UPSTREAM, data=body,
                             headers={"content-type": "application/json"}, timeout=60)
            data = r.content
            self.send_response(r.status_code)
        except Exception as e:
            data = ('{"jsonrpc":"2.0","error":{"code":-32000,"message":"relay: %s"},"id":null}' % e).encode()
            self.send_response(502)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b"ckb relay ok")
    def log_message(self, *a):
        pass

if __name__ == "__main__":
    print(f"relay 127.0.0.1:{PORT} -> {UPSTREAM}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
