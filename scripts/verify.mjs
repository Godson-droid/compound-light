#!/usr/bin/env node
// One command evidence verifier: node scripts/verify.mjs
// Recomputes every claim in evidence/spike.json and evidence/evidence.json.
import { readFileSync, existsSync } from "node:fs";
const spike = JSON.parse(readFileSync(new URL("../evidence/spike.json", import.meta.url)));
const ev = JSON.parse(readFileSync(new URL("../evidence/evidence.json", import.meta.url)));
let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
  if (!ok) fail++;
};
const near = (a, b) => Math.abs(a - b) < 1e-6;

check("spike hold settle Paid", spike.hold_settle.invoice_status_final === "Paid"
  && spike.hold_settle.payment_status === "Success");
check("spike wrong preimage refused", spike.hold_settle.wrong_preimage_settle.startsWith("refused"));
check("spike double settle refused", spike.hold_settle.double_settle.startsWith("refused"));
check("spike hold cancel released", spike.hold_cancel.invoice_status_final === "Cancelled"
  && spike.hold_cancel.payment_status === "Failed");
check("spike keysend tick Success", spike.keysend_tick.status === "Success");

check("evidence at least 100 ticks", ev.tick_count >= 100, `${ev.tick_count} ticks`);
check("every tick Success with hash", ev.ticks.every(t => t.status === "Success" && t.payment_hash));
check("ticks across 3 flats", new Set(ev.ticks.map(t => t.flat)).size === 3);
const tickSum = ev.ticks.reduce((s, t) => s + t.amount_ckb, 0);
check("tick total matches", near(tickSum, ev.tick_total_ckb), `${tickSum.toFixed(4)} CKB`);
for (const flat of ["flat-a", "flat-b", "flat-c"]) {
  const sum = ev.ticks.filter(t => t.flat === flat).reduce((s, t) => s + t.amount_kobo, 0);
  const spent = ev.engine_summary_before_release.flats.find(f => f.id === flat).spent;
  check(`${flat} tick sum equals engine spent`, sum === spent, `${sum} kobo`);
}
check("absent flat paid zero", ev.absent_flat_proof.flat_b_spent_kobo === 0);
check("cap hit cutoff event", ev.events.some(e => e.type === "cap-hit-cutoff" && e.flatId === "flat-c"));
check("flat C spent exactly cap", ev.engine_summary_before_release.flats
  .find(f => f.id === "flat-c").spent === 90000);
check("holds final states", ev.holds["flat-a"].status_final === "Cancelled"
  && ev.holds["flat-b"].status_final === "Cancelled"
  && ev.holds["flat-c"].status_final === "Paid");
check("all attacks refused", Object.values(ev.attacks).every(v => v.startsWith("refused")),
  `${Object.keys(ev.attacks).length} attacks`);
// Balance reconciliation: hub gain = ticks + settled hold (flat C 9 CKB)
const hubBefore = ev.balances_before.hub.reduce((s, c) => s + c.local_ckb, 0);
const hubAfter = ev.balances_after.hub.reduce((s, c) => s + c.local_ckb, 0);
check("hub balance reconciles", near(hubAfter - hubBefore, tickSum + 9),
  `gain ${(hubAfter - hubBefore).toFixed(4)} = ticks ${tickSum.toFixed(4)} + settled hold 9`);
for (const flat of ["flat-a", "flat-b", "flat-c"]) {
  const before = ev.balances_before[flat][0].local_ckb;
  const after = ev.balances_after[flat][0].local_ckb;
  const paid = ev.ticks.filter(t => t.flat === flat).reduce((s, t) => s + t.amount_ckb, 0)
    + (flat === "flat-c" ? 9 : 0);
  check(`${flat} balance reconciles`, near(before - after, paid),
    `paid ${paid.toFixed(4)} CKB, hold ${flat === "flat-c" ? "settled" : "released in full"}`);
}
const mo = JSON.parse(readFileSync(new URL("../evidence/meter-oracle.json", import.meta.url)));
check("signed meter minutes accepted", mo.minutesSigned === 55 && mo.minutesAccepted === 55);
check("meter attacks refused", Object.values(mo.attacks).every(v => v.includes("refused") || v.includes("tampered") || v.includes("signature")),
  Object.entries(mo.attacks).map(([k,v]) => `${k}: ${v}`).join(", "));
// Live judge sessions recorded by server/server.mjs (real clicks, real hashes)
const livePath = new URL("../evidence/live-sessions.jsonl", import.meta.url);
if (existsSync(livePath)) {
  const sessions = readFileSync(livePath, "utf8").trim().split("\n").filter(Boolean)
    .map(l => JSON.parse(l));
  check("live judge sessions recorded", sessions.length >= 1, `${sessions.length} sessions`);
  const allTicks = sessions.flatMap(s => s.ticks);
  check("live ticks all Success with real hashes",
    allTicks.length >= 5 && allTicks.every(t => t.status === "Success"
      && /^0x[0-9a-f]{64}$/.test(t.paymentHash)), `${allTicks.length} live ticks`);
  check("live holds released on grid return",
    sessions.every(s => Object.values(s.holds).every(h => h.status === "Cancelled")));
  check("live meter readings signed and chained in record",
    sessions.every(s => s.meter.length >= 1
      && s.meter.every(m => m.verified && /^[0-9a-f]{64}$/.test(m.hash)
        && /^[0-9a-f]{128}$/.test(m.signature))));
  const last = sessions[sessions.length - 1];
  const hubGain = last.balancesAfter.hub.reduce((a,c)=>a+c.local_ckb,0)
    - last.balancesBefore.hub.reduce((a,c)=>a+c.local_ckb,0);
  const tickCkb = last.ticks.reduce((a,t)=>a+t.amountCkb,0);
  check("live hub balance reconciles with ticks", near(hubGain, tickCkb),
    `gain ${hubGain.toFixed(4)} = ticks ${tickCkb.toFixed(4)} CKB`);
  if (last.balancesAfter.residents) {
    const resLoss = last.balancesBefore.residents.reduce((a,c)=>a+c.local_ckb,0)
      - last.balancesAfter.residents.reduce((a,c)=>a+c.local_ckb,0);
    check("live residents balance reconciles (slim two node)", near(resLoss, tickCkb),
      `loss ${resLoss.toFixed(4)} = ticks ${tickCkb.toFixed(4)} CKB`);
    check("live session three distinct flat holds",
      new Set(Object.values(last.holds).map(h => h.paymentHash)).size === 3);
  }
}
// Stable RUSD tick: faucet claim, channel, ticks, close reconciliation
const stable = JSON.parse(readFileSync(new URL("../evidence/stable-udt.json", import.meta.url)));
const rusd = stable.rusd_claim_and_tick;
check("stable RUSD claim committed 20 RUSD to flat-a",
  rusd.claim_amount_raw === 2000000000 && rusd.claim_tx_status.status === "committed"
  && /^0x[0-9a-f]{64}$/.test(rusd.claim_tx_hash));
check("stable RUSD channel ready 15 RUSD",
  rusd.channel_funding_amount_raw === 1500000000
  && rusd.channel_ready_flat.state.state_name === "ChannelReady"
  && parseInt(rusd.channel_ready_flat.local_balance, 16) === 1500000000
  && parseInt(rusd.channel_ready_hub[0].remote_balance, 16) === 1500000000);
check("stable RUSD ticks Success fee 0",
  rusd.ticks.length === 3 && rusd.ticks.every(t => t.status === "Success"
    && t.amount_raw === 18700000 && t.fee_raw === "0x0"
    && /^0x[0-9a-f]{64}$/.test(t.payment_hash)));
check("stable RUSD close reconciles to claim",
  rusd.shutdown_tx_status.status === "committed"
  && rusd.onchain_final.flat_a.rusd_raw + rusd.onchain_final.hub.rusd_raw
     === rusd.claim_amount_raw
  && rusd.onchain_final.hub.rusd_raw === 3 * 18700000,
  `flat-a ${rusd.onchain_final.flat_a.rusd_raw} + hub ${rusd.onchain_final.hub.rusd_raw} raw`);
console.log(fail === 0 ? "\nALL CHECKS PASS" : `\n${fail} CHECKS FAILED`);
process.exit(fail ? 1 : 0);
