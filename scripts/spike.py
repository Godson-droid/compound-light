#!/usr/bin/env python3
"""Fiber spike: hold invoice settle, hold cancel/release, keysend tick.
Kill criteria for Compound Light. Writes evidence/spike.json."""
import hashlib, json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from fiberrpc import rpc, hx, unhx

CKB = 100_000_000
os.chdir(os.path.join(os.path.dirname(__file__), ".."))
ev = {"started": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}

def balances():
    out = {}
    for n in ["hub", "flat-a", "flat-b", "flat-c"]:
        chans = rpc(n, "list_channels", [{}])["channels"]
        out[n] = [{"state": c["state"]["state_name"],
                   "local_ckb": unhx(c["local_balance"]) / CKB,
                   "remote_ckb": unhx(c["remote_balance"]) / CKB,
                   "channel_id": c.get("channel_id")} for c in chans]
    return out

def wait_payment(node, payment_hash, want=("Success", "Failed"), tries=30):
    for _ in range(tries):
        p = rpc(node, "get_payment", [{"payment_hash": payment_hash}])
        if p["status"] in want:
            return p
        time.sleep(2)
    return p

def wait_invoice(node, payment_hash, want, tries=30):
    inv = None
    for _ in range(tries):
        inv = rpc(node, "get_invoice", [{"payment_hash": payment_hash}])
        if inv["status"] in want:
            return inv
        time.sleep(2)
    return inv

ev["balances_before"] = balances()
print("before", json.dumps(ev["balances_before"]), flush=True)
hub_pub = rpc("hub", "node_info")["pubkey"]
ev["hub_pubkey"] = hub_pub

# 1. Hold invoice settle path (arrears settlement by meter preimage)
preimage = os.urandom(32)
pay_hash = "0x" + hashlib.sha256(preimage).hexdigest()
inv = rpc("hub", "new_invoice", [{"amount": hx(50 * CKB), "currency": "Fibt",
                                  "payment_hash": pay_hash,
                                  "description": "Compound Light cap hold spike",
                                  "expiry": hx(3600), "hash_algorithm": "sha256"}])
print("hold invoice", inv, flush=True)
ev["hold_settle"] = {"invoice": inv["invoice_address"], "payment_hash": pay_hash, "amount_ckb": 50}
pay = rpc("flat-b", "send_payment", [{"invoice": inv["invoice_address"]}])
print("pay hold", pay, flush=True)
inv_state = wait_invoice("hub", pay_hash, ("Received", "Paid", "Cancelled", "Expired"))
print("invoice after pay", inv_state, flush=True)
ev["hold_settle"]["invoice_status_after_pay"] = inv_state["status"]
# manager custody attack: settle with wrong preimage must fail
try:
    rpc("hub", "settle_invoice", [{"payment_hash": pay_hash,
                                   "payment_preimage": "0x" + os.urandom(32).hex()}])
    ev["hold_settle"]["wrong_preimage_settle"] = "UNEXPECTED SUCCESS"
except Exception as e:
    ev["hold_settle"]["wrong_preimage_settle"] = f"refused: {e}"
print("wrong preimage:", ev["hold_settle"]["wrong_preimage_settle"], flush=True)
rpc("hub", "settle_invoice", [{"payment_hash": pay_hash,
                               "payment_preimage": "0x" + preimage.hex()}])
p = wait_payment("flat-b", pay_hash)
inv_state = wait_invoice("hub", pay_hash, ("Paid",))
print("settled payment", p["status"], "invoice", inv_state["status"], flush=True)
ev["hold_settle"]["payment_status"] = p["status"]
ev["hold_settle"]["invoice_status_final"] = inv_state["status"]
# double settle attack
try:
    rpc("hub", "settle_invoice", [{"payment_hash": pay_hash,
                                   "payment_preimage": "0x" + preimage.hex()}])
    ev["hold_settle"]["double_settle"] = "UNEXPECTED SUCCESS"
except Exception as e:
    ev["hold_settle"]["double_settle"] = f"refused: {e}"
print("double settle:", ev["hold_settle"]["double_settle"], flush=True)

# 2. Hold invoice cancel/release path (grid return releases unused cap)
preimage2 = os.urandom(32)
pay_hash2 = "0x" + hashlib.sha256(preimage2).hexdigest()
inv2 = rpc("hub", "new_invoice", [{"amount": hx(50 * CKB), "currency": "Fibt",
                                   "payment_hash": pay_hash2,
                                   "description": "Compound Light cap hold release spike",
                                   "expiry": hx(3600), "hash_algorithm": "sha256"}])
ev["hold_cancel"] = {"invoice": inv2["invoice_address"], "payment_hash": pay_hash2, "amount_ckb": 50}
pay2 = rpc("flat-b", "send_payment", [{"invoice": inv2["invoice_address"]}])
inv_state2 = wait_invoice("hub", pay_hash2, ("Received", "Paid", "Cancelled"))
print("hold2 after pay", inv_state2["status"], flush=True)
ev["hold_cancel"]["invoice_status_after_pay"] = inv_state2["status"]
try:
    r = rpc("hub", "cancel_invoice", [{"payment_hash": pay_hash2}])
    ev["hold_cancel"]["cancel_result"] = r
except Exception as e:
    ev["hold_cancel"]["cancel_result"] = f"error: {e}"
print("cancel:", ev["hold_cancel"]["cancel_result"], flush=True)
p2 = wait_payment("flat-b", pay_hash2)
inv_state2 = wait_invoice("hub", pay_hash2, ("Cancelled", "Paid", "Expired"))
print("hold2 payment", p2["status"], "invoice", inv_state2["status"], flush=True)
ev["hold_cancel"]["payment_status"] = p2["status"]
ev["hold_cancel"]["invoice_status_final"] = inv_state2["status"]

# 3. Keysend tick payment
tick = rpc("flat-b", "send_payment", [{"target_pubkey": hub_pub,
                                       "amount": hx(1 * CKB), "keysend": True}])
print("keysend", tick, flush=True)
tp = wait_payment("flat-b", tick["payment_hash"])
print("keysend final", tp["status"], flush=True)
ev["keysend_tick"] = {"payment_hash": tick["payment_hash"], "amount_ckb": 1,
                      "status": tp["status"], "fee_ckb": unhx(tp.get("fee", "0x0")) / CKB}

ev["balances_after"] = balances()
print("after", json.dumps(ev["balances_after"]), flush=True)
os.makedirs("evidence", exist_ok=True)
json.dump(ev, open("evidence/spike.json", "w"), indent=2)
print("SPIKE DONE")
