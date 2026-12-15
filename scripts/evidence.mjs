#!/usr/bin/env node
// Compound Light evidence run on real Fiber testnet channels.
// Engine drives the night; every tick is a real keysend, holds are real
// hold invoices on the hub node. Writes evidence/evidence.json.
import { CompoundLight } from "../src/engine.mjs";
import { writeFileSync, mkdirSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";

const RPC = { hub: 8227, "flat-a": 8237, "flat-b": 8247, "flat-c": 8257 };
const CKB = 100_000_000;
const SHANNONS_PER_KOBO = 10_000; // demo scale 1 CKB = ₦100 = 10,000 kobo
const hx = n => "0x" + BigInt(n).toString(16);
const unhx = s => Number(BigInt(s));
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function rpc(node, method, params = []) {
  const res = await fetch(`http://127.0.0.1:${RPC[node]}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }),
  });
  const out = await res.json();
  if (out.error) throw new Error(`${node} ${method}: ${JSON.stringify(out.error)}`);
  return out.result;
}
async function waitPayment(node, hash) {
  for (let i = 0; i < 40; i++) {
    const p = await rpc(node, "get_payment", [{ payment_hash: hash }]);
    if (p.status === "Success" || p.status === "Failed") return p;
    await sleep(500);
  }
  throw new Error("payment timeout " + hash);
}
async function waitInvoice(node, hash, want) {
  for (let i = 0; i < 40; i++) {
    const inv = await rpc(node, "get_invoice", [{ payment_hash: hash }]);
    if (want.includes(inv.status)) return inv;
    await sleep(500);
  }
  throw new Error("invoice timeout " + hash);
}
async function channelBalances() {
  const out = {};
  for (const n of Object.keys(RPC)) {
    const { channels } = await rpc(n, "list_channels", [{}]);
    out[n] = channels.map(c => ({
      state: c.state.state_name, channel_id: c.channel_id,
      local_ckb: unhx(c.local_balance) / CKB, remote_ckb: unhx(c.remote_balance) / CKB,
    }));
  }
  return out;
}

const ev = { started: new Date().toISOString(), scale: "1 testnet CKB shown as ₦100",
             minute_cost_kobo: 18700, ticks: [], attacks: {} };
ev.balances_before = await channelBalances();
const hubPub = (await rpc("hub", "node_info")).pubkey;
ev.hub_pubkey = hubPub;

const engine = new CompoundLight({
  minuteCost: 18700, fuelLitres: 40, fuelPricePerLitre: 140000,
  flats: [
    { id: "flat-a", name: "Flat A", loadBand: 2 },
    { id: "flat-b", name: "Flat B", loadBand: 1 },
    { id: "flat-c", name: "Flat C", loadBand: 3 },
  ],
});
const caps = { "flat-a": 800000, "flat-b": 400000, "flat-c": 90000 }; // kobo
const holds = {};
for (const [flat, cap] of Object.entries(caps)) {
  engine.placeHold(flat, cap);
  const preimage = randomBytes(32);
  const paymentHash = "0x" + createHash("sha256").update(preimage).digest("hex");
  const inv = await rpc("hub", "new_invoice", [{
    amount: hx(cap * SHANNONS_PER_KOBO), currency: "Fibt", payment_hash: paymentHash,
    description: `Compound Light cap hold ${flat}`, expiry: hx(7200), hash_algorithm: "sha256",
  }]);
  await rpc(flat, "send_payment", [{ invoice: inv.invoice_address }]);
  const state = await waitInvoice("hub", paymentHash, ["Received"]);
  holds[flat] = { preimage, paymentHash, invoice: inv.invoice_address, cap_kobo: cap,
                  cap_ckb: cap * SHANNONS_PER_KOBO / CKB, status_after_pay: state.status };
  console.log(flat, "hold held", holds[flat].cap_ckb, "CKB");
}
ev.holds = Object.fromEntries(Object.entries(holds).map(([k, v]) =>
  [k, { payment_hash: v.paymentHash, invoice: v.invoice, cap_ckb: v.cap_ckb,
        status_after_pay: v.status_after_pay }]));

// Manager custody attacks before the night starts
try { engine.settleHold("flat-a", { byRole: "manager", arrearsProven: true });
  ev.attacks.manager_settle_engine = "UNEXPECTED SUCCESS";
} catch (e) { ev.attacks.manager_settle_engine = "refused: " + e.message; }
try { await rpc("hub", "settle_invoice", [{ payment_hash: holds["flat-a"].paymentHash,
        payment_preimage: "0x" + randomBytes(32).toString("hex") }]);
  ev.attacks.manager_settle_wrong_preimage = "UNEXPECTED SUCCESS";
} catch (e) { ev.attacks.manager_settle_wrong_preimage = "refused: " + e.message; }
console.log("manager attacks refused");

// The night: A and C on, B absent first 10 minutes then joins. C cap hits.
engine.switchOn("flat-a"); engine.switchOn("flat-c");
engine.startGenerator();
let absentProof = null;
for (let m = 1; m <= 55; m++) {
  if (m === 11) { engine.switchOn("flat-b"); console.log("flat-b joins at minute 11"); }
  const charges = engine.tick("minute-" + m);
  await Promise.all(charges.map(async ch => {
    const amountShannons = ch.amount * SHANNONS_PER_KOBO;
    const pay = await rpc(ch.flatId, "send_payment", [{
      target_pubkey: hubPub, amount: hx(amountShannons), keysend: true }]);
    const done = await waitPayment(ch.flatId, pay.payment_hash);
    if (done.status !== "Success") throw new Error("tick failed " + JSON.stringify(done));
    ev.ticks.push({ minute: ch.minute, flat: ch.flatId, amount_kobo: ch.amount,
                    amount_ckb: amountShannons / CKB, payment_hash: pay.payment_hash,
                    status: done.status });
  }));
  if (m === 10) absentProof = { minute: 10, flat_b_spent_kobo: engine.flats.get("flat-b").spent };
  if (m % 10 === 0) console.log("minute", m, "ticks so far", ev.ticks.length);
}
ev.absent_flat_proof = absentProof;
ev.engine_summary_before_release = engine.summary();
console.log("night done", JSON.stringify(ev.engine_summary_before_release.flats));

// Replay attacks
try { engine.tick("minute-55"); ev.attacks.replay_tick_engine = "UNEXPECTED SUCCESS";
} catch (e) { ev.attacks.replay_tick_engine = "refused: " + e.message; }
try {
  const first = ev.ticks[0];
  await rpc(first.flat, "send_payment", [{ target_pubkey: hubPub,
    amount: hx(first.amount_kobo * SHANNONS_PER_KOBO), keysend: true,
    payment_hash: first.payment_hash }]);
  ev.attacks.replay_payment_hash = "accepted by node (check status)";
} catch (e) { ev.attacks.replay_payment_hash = "refused: " + e.message; }
console.log("replay attacks done");

// Flat C hit its cap and its feed was cut: arrears settlement by meter preimage
engine.settleHold("flat-c", { byRole: "meter", arrearsProven: true });
await rpc("hub", "settle_invoice", [{ payment_hash: holds["flat-c"].paymentHash,
  payment_preimage: "0x" + holds["flat-c"].preimage.toString("hex") }]);
ev.holds["flat-c"].status_final =
  (await waitInvoice("hub", holds["flat-c"].paymentHash, ["Paid"])).status;
try { await rpc("hub", "settle_invoice", [{ payment_hash: holds["flat-c"].paymentHash,
        payment_preimage: "0x" + holds["flat-c"].preimage.toString("hex") }]);
  ev.attacks.double_settle = "UNEXPECTED SUCCESS";
} catch (e) { ev.attacks.double_settle = "refused: " + e.message; }
console.log("flat-c hold settled, double settle refused");

// Grid returns: A and B holds released unused
const released = engine.gridReturn();
ev.grid_return_released = released;
for (const flat of ["flat-a", "flat-b"]) {
  await rpc("hub", "cancel_invoice", [{ payment_hash: holds[flat].paymentHash }]);
  ev.holds[flat].status_final =
    (await waitInvoice("hub", holds[flat].paymentHash, ["Cancelled"])).status;
  console.log(flat, "hold released");
}

ev.engine_summary_final = engine.summary();
ev.events = engine.events;
ev.balances_after = await channelBalances();
ev.tick_count = ev.ticks.length;
ev.tick_total_ckb = ev.ticks.reduce((s, t) => s + t.amount_ckb, 0);
ev.finished = new Date().toISOString();
mkdirSync(new URL("../evidence", import.meta.url), { recursive: true });
writeFileSync(new URL("../evidence/evidence.json", import.meta.url), JSON.stringify(ev, null, 2));
console.log("EVIDENCE DONE ticks", ev.tick_count, "total CKB", ev.tick_total_ckb);
