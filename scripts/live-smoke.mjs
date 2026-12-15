// Full live judge path smoke: session holds -> start -> toggle C on, B off ->
// wait ticks -> grid return releases holds. Asserts real hashes throughout.
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(path, body) {
  const r = await fetch(BASE + path, body ? { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const out = await r.json();
  if (!r.ok) throw new Error(path + " " + r.status + " " + JSON.stringify(out));
  return out;
}
const health = await api("/api/health");
console.log("health ok", health.ok, Object.keys(health.nodes).join(","));
if (Object.keys(health.nodes).sort().join(",") !== "hub,residents")
  throw new Error("expected slim two node stack hub,residents");
const { token, state: s0 } = await api("/api/session", {});
console.log("holds", Object.entries(s0.holds).map(([k,v]) => `${k}:${v.status}:${v.paymentHash.slice(0,14)}`).join(" "));
if (new Set(Object.values(s0.holds).map(v => v.paymentHash)).size !== 3)
  throw new Error("three flats must hold three distinct hold invoices");
for (const v of Object.values(s0.holds))
  if (v.status !== "Received" || !/^0x[0-9a-f]{64}$/.test(v.paymentHash)) throw new Error("bad hold");
await api("/api/start", { token });
await sleep(7000);
let st = await api("/api/state");
console.log("after start minute", st.summary.minute, "ticks", st.ticks.length,
  st.ticks.map(t => `${t.flat}:${t.amountKobo}:${t.paymentHash.slice(0,14)}`).join(" "));
await api("/api/toggle", { token, flat: "flat-c", on: true });
await api("/api/toggle", { token, flat: "flat-b", on: false });
const bSpentBefore = st.summary.flats.find(f => f.id === "flat-b").spent;
await sleep(7000);
st = await api("/api/state");
const b = st.summary.flats.find(f => f.id === "flat-b");
const c = st.summary.flats.find(f => f.id === "flat-c");
console.log("minute", st.summary.minute, "ticks", st.ticks.length, "B spent", b.spent,
  "C spent", c.spent, "meter readings", st.meter.length);
if (b.spent !== bSpentBefore) throw new Error("flat-b charged while off");
if (c.spent <= 0) throw new Error("flat-c not charged after toggle on");
if (!st.ticks.every(t => t.status === "Success" && /^0x[0-9a-f]{64}$/.test(t.paymentHash)))
  throw new Error("bad tick hash/status");
if (!st.meter.every(m => m.verified && /^[0-9a-f]{64}$/.test(m.hash))) throw new Error("bad meter log");
const out = await api("/api/grid", { token });
st = out.state;
console.log("phase", st.phase, "holds", Object.entries(st.holds).map(([k,v]) => `${k}:${v.status}`).join(" "));
console.log("summary", JSON.stringify(st.summary.flats.map(f => [f.id, f.spent, f.ticks, f.holdState])));
console.log("hub local before/after",
  st.balancesBefore.hub.reduce((a,c)=>a+c.local_ckb,0).toFixed(4),
  st.balancesAfter.hub.reduce((a,c)=>a+c.local_ckb,0).toFixed(4));
if (st.phase !== "done") throw new Error("not done");
if (!Object.values(st.holds).every(h => h.status === "Cancelled")) throw new Error("holds not cancelled");
const hubGain = st.balancesAfter.hub.reduce((a,c)=>a+c.local_ckb,0)
  - st.balancesBefore.hub.reduce((a,c)=>a+c.local_ckb,0);
const tickCkb = st.ticks.reduce((a,t)=>a+t.amountCkb,0);
const resLoss = st.balancesBefore.residents.reduce((a,c)=>a+c.local_ckb,0)
  - st.balancesAfter.residents.reduce((a,c)=>a+c.local_ckb,0);
console.log("reconcile hub gain", hubGain.toFixed(4), "residents loss", resLoss.toFixed(4), "ticks", tickCkb.toFixed(4));
if (Math.abs(hubGain - tickCkb) > 1e-6 || Math.abs(resLoss - tickCkb) > 1e-6)
  throw new Error("two node balances do not reconcile with ticks");
console.log("LIVE SMOKE PASS");
