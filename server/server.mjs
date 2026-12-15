// Compound Light live judge server.
// Serves the page and drives REAL Fiber testnet payments on pre-funded
// fnn nodes. Slim two-node live architecture for 512 MB hosts: one hub
// node plus one residents node carrying three separate flat accounts,
// each with its own cap hold invoice and tick accounting on one channel.
// (The evidence night used separate flat nodes; see evidence/.)
// Disposable testnet
// funds only. Rate limited, one active session, capped amounts, session
// expiry auto-releases holds. Signed meter oracle gates every tick.
import { createServer } from "node:http";
import { readFileSync, appendFileSync, mkdirSync, existsSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CompoundLight } from "../src/engine.mjs";
import { makeMeter, signReading, makeVerifier, verifyReading } from "../src/meter-oracle.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 8787);
// Render (and any PaaS) routes only to a port bound on all interfaces.
// Binding 127.0.0.1 makes the deploy fail its port scan, so default
// 0.0.0.0; set HOST=127.0.0.1 for a purely local run.
export const HOST = process.env.HOST || "0.0.0.0";
// Bootstrap progress written by deploy/bootstrap.py while faucet claims
// and channel opening run in the background. The HTTP server binds
// immediately and reports this progress on /api/health instead of
// blocking the port until the channel is ready.
let bootstrapStatusPath = process.env.BOOTSTRAP_STATUS_PATH ||
  join(ROOT, "run", "bootstrap-status.json");
export function readBootstrapStatus() {
  try {
    const s = JSON.parse(readFileSync(bootstrapStatusPath, "utf8"));
    if (s && typeof s.stage === "string") return s;
  } catch { /* no bootstrap running (local pre-funded stack) */ }
  return null;
}
export const RPC = { hub: Number(process.env.HUB_RPC_PORT || 8227),
  residents: Number(process.env.RESIDENTS_RPC_PORT || 8237) };
const P2P = { hub: Number(process.env.HUB_P2P_PORT || 8228) };
export const FLAT_IDS = ["flat-a", "flat-b", "flat-c"];
const CKB = 100_000_000, SHANNONS_PER_KOBO = 10_000;
const MINUTE_COST = 18700; // kobo = 1.87 testnet CKB at demo scale 1 CKB = NGN100
const CAPS = { "flat-a": 200000, "flat-b": 120000, "flat-c": 150000 }; // kobo
const MAX_MINUTES = 12, TICK_MS = 3000, SESSION_TTL_MS = 8 * 60 * 1000;
const MAX_SESSIONS_PER_DAY = 60;
const hx = n => "0x" + BigInt(n).toString(16);
const sleep = ms => new Promise(r => setTimeout(r, ms));

export class RateLimiter {
  constructor(limit, windowMs) { this.limit = limit; this.windowMs = windowMs; this.hits = new Map(); }
  allow(key, now = Date.now()) {
    const arr = (this.hits.get(key) || []).filter(t => now - t < this.windowMs);
    if (arr.length >= this.limit) { this.hits.set(key, arr); return false; }
    arr.push(now); this.hits.set(key, arr); return true;
  }
}
const sessionLimiter = new RateLimiter(6, 3600_000);   // 6 sessions / IP / hour
const postLimiter = new RateLimiter(90, 60_000);       // 90 POSTs / IP / minute

async function rpc(node, method, params = [], timeoutMs = 15000) {
  const res = await fetch(`http://127.0.0.1:${RPC[node]}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const out = await res.json();
  if (out.error) throw new Error(`${node} ${method}: ${JSON.stringify(out.error)}`);
  return out.result;
}
async function waitPayment(node, hash) {
  for (let i = 0; i < 60; i++) {
    const p = await rpc(node, "get_payment", [{ payment_hash: hash }]);
    if (p.status === "Success" || p.status === "Failed") return p;
    await sleep(500);
  }
  throw new Error("payment timeout " + hash);
}
async function waitInvoice(node, hash, want) {
  for (let i = 0; i < 60; i++) {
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
    out[n] = channels.map(c => ({ state: c.state.state_name, channel_id: c.channel_id,
      local_ckb: Number(BigInt(c.local_balance)) / CKB,
      remote_ckb: Number(BigInt(c.remote_balance)) / CKB }));
  }
  return out;
}
async function ensurePeers() {
  const hub = await rpc("hub", "node_info");
  try { await rpc("residents", "connect_peer",
    [{ pubkey: hub.pubkey, address: `/ip4/127.0.0.1/tcp/${P2P.hub}` }]); }
  catch { /* already connected */ }
  for (let i = 0; i < 20; i++) {
    const { peers } = await rpc("residents", "list_peers");
    if (peers.some(p => p.pubkey === hub.pubkey)) break;
    await sleep(500);
  }
  await sleep(1500); // channel reestablish after reconnect
  return hub.pubkey;
}

// daily session counter, persisted so restarts do not reset the cap
const counterPath = join(ROOT, "run", "session-counter.json");
function bumpDailyCounter() {
  const today = new Date().toISOString().slice(0, 10);
  let c = { day: today, count: 0 };
  try { c = JSON.parse(readFileSync(counterPath, "utf8")); } catch {}
  if (c.day !== today) c = { day: today, count: 0 };
  if (c.count >= MAX_SESSIONS_PER_DAY) return false;
  c.count += 1;
  mkdirSync(dirname(counterPath), { recursive: true });
  writeFileSync(counterPath, JSON.stringify(c));
  return true;
}

let session = null; // single active judge session

function publicState() {
  if (!session) return { active: false };
  const s = session;
  return {
    active: true, phase: s.phase, error: s.error || null,
    startedAt: s.startedAt, expiresAt: s.expiresAt,
    hubPubkey: s.hubPubkey, minuteCostKobo: MINUTE_COST,
    summary: s.engine.summary(),
    holds: Object.fromEntries(Object.entries(s.holds).map(([k, v]) => [k,
      { paymentHash: v.paymentHash, capKobo: v.capKobo, capCkb: v.capKobo * SHANNONS_PER_KOBO / CKB,
        status: v.status }])),
    ticks: s.ticks, meter: s.meterLog.slice(-12),
    balancesBefore: s.balancesBefore, balancesAfter: s.balancesAfter || null,
    feed: s.feed.slice(-14).reverse(),
  };
}
function feed(html, amt = "") { session.feed.push({ html, amt, at: new Date().toISOString() }); }

async function createSession() {
  if (session && session.phase !== "done" && Date.now() < session.expiresAt)
    throw Object.assign(new Error("another judge session is live, try again in a few minutes"), { code: 409 });
  if (!bumpDailyCounter())
    throw Object.assign(new Error("daily demo session cap reached, evidence pack still open"), { code: 429 });
  const hubPubkey = await ensurePeers();
  const engine = new CompoundLight({ minuteCost: MINUTE_COST, fuelLitres: 40, fuelPricePerLitre: 140000,
    flats: [ { id: "flat-a", name: "Flat A · Adaeze", loadBand: 2 },
             { id: "flat-b", name: "Flat B · Bola", loadBand: 1 },
             { id: "flat-c", name: "Flat C · Chidi", loadBand: 3 } ] });
  const meter = makeMeter("compound-light-live");
  session = { token: randomBytes(24).toString("hex"), phase: "placing-holds", engine, meter,
    verifier: makeVerifier("compound-light-live", meter.publicKey),
    holds: {}, ticks: [], meterLog: [], feed: [], hubPubkey,
    startedAt: new Date().toISOString(), expiresAt: Date.now() + SESSION_TTL_MS,
    balancesBefore: await channelBalances(), timer: null, ticking: false, error: null };
  // A and B on by default, C off (absent pays zero until judge toggles)
  for (const [flat, cap] of Object.entries(CAPS)) {
    engine.placeHold(flat, cap);
    const preimage = randomBytes(32);
    const paymentHash = "0x" + createHash("sha256").update(preimage).digest("hex");
    const inv = await rpc("hub", "new_invoice", [{ amount: hx(cap * SHANNONS_PER_KOBO),
      currency: "Fibt", payment_hash: paymentHash,
      description: `Compound Light live cap hold ${flat}`, expiry: hx(3600), hash_algorithm: "sha256" }]);
    await rpc("residents", "send_payment", [{ invoice: inv.invoice_address }]);
    const st = await waitInvoice("hub", paymentHash, ["Received"]);
    session.holds[flat] = { preimage, paymentHash, invoice: inv.invoice_address,
      capKobo: cap, status: st.status };
    feed(`<b>${flat}</b> cap hold locked on Fiber<br><span class="hash">hold ${paymentHash}</span>`,
      `₦${(cap / 100).toLocaleString("en-NG")} held`);
  }
  engine.switchOn("flat-a"); engine.switchOn("flat-b");
  session.phase = "ready";
  return session;
}

async function doTick() {
  const s = session;
  if (!s || s.phase !== "running" || s.ticking) return;
  s.ticking = true;
  try {
    const sum = s.engine.summary();
    const reading = signReading(s.meter, { generatorOn: true,
      litresUsed: Math.round((MINUTE_COST / 140000) * 1000) / 1000,
      flats: sum.flats.map(f => ({ id: f.id, on: f.on, loadBand: f.loadBand })) });
    const verdict = verifyReading(s.verifier, reading);
    if (!verdict.ok) throw new Error("meter reading refused: " + verdict.reason);
    s.meterLog.push({ minute: reading.minute, hash: reading.hash,
      signature: reading.signature, litresUsed: reading.litresUsed, verified: true });
    const charges = s.engine.tick("live-minute-" + reading.minute);
    for (const ch of charges) {
      const amountShannons = ch.amount * SHANNONS_PER_KOBO;
      const pay = await rpc("residents", "send_payment",
        [{ target_pubkey: s.hubPubkey, amount: hx(amountShannons), keysend: true }]);
      const done = await waitPayment("residents", pay.payment_hash);
      if (done.status !== "Success") throw new Error(`tick payment failed ${ch.flatId} ${pay.payment_hash}`);
      s.ticks.push({ minute: ch.minute, flat: ch.flatId, amountKobo: ch.amount,
        amountCkb: amountShannons / CKB, paymentHash: pay.payment_hash, status: done.status,
        meterHash: reading.hash });
      feed(`<b>${ch.flatId}</b> minute ${ch.minute} tick settled<br><span class="hash">keysend ${pay.payment_hash}</span>`,
        `₦${(ch.amount / 100).toLocaleString("en-NG")}`);
    }
    if (charges.length === 0)
      feed(`<b>Minute ${reading.minute}</b> no flat switched on, nobody charged`, "₦0");
    if (s.engine.minute >= MAX_MINUTES) await gridReturn("session minute cap reached");
  } catch (e) {
    s.error = String(e.message || e);
    feed(`<b>Tick paused</b> ${s.error}`, "");
    clearInterval(s.timer);
  } finally { s.ticking = false; }
}

async function gridReturn(reason = "grid returned") {
  const s = session;
  if (!s || s.phase === "done") return;
  clearInterval(s.timer);
  s.phase = "releasing";
  if (s.engine.state === "running") s.engine.gridReturn();
  else if (s.engine.state === "idle") s.engine.endWindow();
  for (const [flat, h] of Object.entries(s.holds)) {
    if (h.status !== "Received") continue;
    const inv = await rpc("hub", "cancel_invoice", [{ payment_hash: h.paymentHash }]);
    h.status = inv.status || "Cancelled";
    const spent = s.engine.flats.get(flat).spent;
    feed(`<b>${flat}</b> unused cap released (${reason})<br><span class="hash">cancel hold ${h.paymentHash} · ${h.status}</span>`,
      `₦${((h.capKobo - spent) / 100).toLocaleString("en-NG")} back`);
  }
  s.balancesAfter = await channelBalances();
  s.phase = "done";
  // append durable evidence record (hashes only, no secrets, no preimages)
  const rec = { at: new Date().toISOString(), reason, hubPubkey: s.hubPubkey,
    summary: s.engine.summary(),
    holds: Object.fromEntries(Object.entries(s.holds).map(([k, v]) =>
      [k, { paymentHash: v.paymentHash, capKobo: v.capKobo, status: v.status }])),
    ticks: s.ticks, meter: s.meterLog,
    balancesBefore: s.balancesBefore, balancesAfter: s.balancesAfter };
  mkdirSync(join(ROOT, "evidence"), { recursive: true });
  appendFileSync(join(ROOT, "evidence", "live-sessions.jsonl"), JSON.stringify(rec) + "\n");
}

// expiry watchdog: auto-release holds so funds never stay locked
setInterval(async () => {
  if (session && session.phase !== "done" && Date.now() > session.expiresAt) {
    try { await gridReturn("session expired"); } catch (e) { session.error = String(e.message || e); }
  }
}, 15000).unref?.();

function send(res, code, body, type = "application/json") {
  const data = type === "application/json" ? JSON.stringify(body) : body;
  res.writeHead(code, { "content-type": type, "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET,POST,OPTIONS",
    "x-content-type-options": "nosniff", "cache-control": "no-store" });
  res.end(data);
}
async function readBody(req) {
  let raw = "";
  for await (const chunk of req) { raw += chunk; if (raw.length > 8192) throw new Error("body too large"); }
  return raw ? JSON.parse(raw) : {};
}
function requireToken(body) {
  if (!session || body.token !== session.token)
    throw Object.assign(new Error("no live session for this token"), { code: 403 });
  session.expiresAt = Date.now() + SESSION_TTL_MS;
}

// Live readiness probe: nodes up plus a ChannelReady channel. This is
// ground truth; the bootstrap status file is advisory progress and can
// be stale (e.g. a bootstrap restart overwrote it after ready).
async function probeReady() {
  const nodes = {};
  for (const n of Object.keys(RPC)) {
    try { const i = await rpc(n, "node_info", [], 3000); nodes[n] = { up: true, pubkey: i.pubkey }; }
    catch { nodes[n] = { up: false }; }
  }
  const allUp = Object.values(nodes).every(n => n.up);
  let channels = null;
  if (allUp) { try { channels = await channelBalances(); } catch { channels = null; } }
  const ready = allUp && !!channels &&
    Object.values(channels).flat().some(c => c.state === "ChannelReady");
  return { nodes, channels, ready };
}

// Static pages served by exact route only (no directory traversal
// surface). A missing file in a slim deploy bundle must answer 404,
// never leak a 500 ENOENT with a filesystem path to judges.
export const STATIC_ROUTES = {
  "/": "index.html", "/index.html": "index.html",
  "/survey": "survey.html", "/survey.html": "survey.html",
  "/meter": "meter.html", "/meter.html": "meter.html",
};
// Inline favicon: no file dependency, so it cannot ENOENT in any bundle.
export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
  `<rect width="64" height="64" rx="14" fill="#0b3d2e"/>` +
  `<path d="M36 6 14 38h14l-4 20 24-34H33z" fill="#b6f09c"/></svg>`;
export function sendStatic(res, webRoot, file) {
  try {
    return send(res, 200, readFileSync(join(webRoot, file), "utf8"),
      "text/html; charset=utf-8");
  } catch (e) {
    if (e && (e.code === "ENOENT" || e.code === "ENOTDIR"))
      return send(res, 404, { error: "not found" });
    throw e;
  }
}

export function createApp(opts = {}) {
  if (opts.bootstrapStatusPath) bootstrapStatusPath = opts.bootstrapStatusPath;
  const webRoot = opts.webRoot || join(ROOT, "web");
  return createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "?").split(",")[0].trim();
    try {
      if (req.method === "OPTIONS") return send(res, 204, "");
      if ((req.method === "GET" || req.method === "HEAD") &&
          (url.pathname === "/favicon.ico" || url.pathname === "/favicon.svg"))
        return send(res, 200, req.method === "HEAD" ? "" : FAVICON_SVG,
          "image/svg+xml");
      if ((req.method === "GET" || req.method === "HEAD") && STATIC_ROUTES[url.pathname])
        return sendStatic(res, webRoot, STATIC_ROUTES[url.pathname]);
      if (req.method === "GET" && url.pathname === "/api/health") {
        // Liveness is 200 as soon as HTTP binds so the host port scan
        // and health check pass during bootstrap; readiness (nodes up
        // plus a ChannelReady channel) is reported separately with
        // the bootstrap stage so judges see progress, not a dead page.
        const bootstrap = readBootstrapStatus();
        const { nodes, channels, ready } = await probeReady();
        return send(res, 200, { ok: true, ready,
          architecture: "two-node: hub + residents (3 flat accounts)",
          bootstrap: ready
            ? { ...(bootstrap || {}), stage: "ready", detail: "channel ready, live sessions open" }
            : bootstrap || { stage: "unknown",
                detail: "no bootstrap status file; nodes not ready yet" },
          nodes, channels, session: publicState() });
      }
      if (req.method === "GET" && url.pathname === "/api/state")
        return send(res, 200, publicState());
      if (req.method !== "POST") return send(res, 404, { error: "not found" });
      if (!postLimiter.allow(ip)) return send(res, 429, { error: "rate limited, slow down" });
      const body = await readBody(req);
      if (url.pathname === "/api/session") {
        const bootstrap = readBootstrapStatus();
        if (bootstrap && bootstrap.stage !== "ready" && !(await probeReady()).ready)
          return send(res, 503, { error: `demo still warming up (${bootstrap.stage}: ` +
            `${bootstrap.detail || "bootstrap in progress"}), retry in a minute`,
            bootstrap });
        if (!sessionLimiter.allow(ip)) return send(res, 429, { error: "session rate limit for this address" });
        let s;
        try { s = await createSession(); }
        catch (e) { if (session && session.phase === "placing-holds") session = null; throw e; }
        return send(res, 200, { token: s.token, state: publicState() });
      }
      if (url.pathname === "/api/start") {
        requireToken(body);
        if (session.phase !== "ready") return send(res, 409, { error: "session not ready: " + session.phase });
        session.engine.startGenerator();
        session.phase = "running";
        feed("<b>Generator started</b> · signed meter ticking, holds locked", "");
        session.timer = setInterval(doTick, TICK_MS);
        doTick();
        return send(res, 200, { state: publicState() });
      }
      if (url.pathname === "/api/toggle") {
        requireToken(body);
        const flat = String(body.flat || "");
        if (!CAPS[flat]) return send(res, 400, { error: "unknown flat" });
        if (body.on) session.engine.switchOn(flat); else session.engine.switchOff(flat);
        feed(`<b>${flat}</b> switched ${body.on ? "on" : "off"} by judge`, body.on ? "" : "₦0 while off");
        return send(res, 200, { state: publicState() });
      }
      if (url.pathname === "/api/grid") {
        requireToken(body);
        await gridReturn("grid returned");
        return send(res, 200, { state: publicState() });
      }
      return send(res, 404, { error: "not found" });
    } catch (e) {
      return send(res, e.code || 500, { error: String(e.message || e) });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Bind first, before any bootstrap work: the host must see the port
  // open within seconds while faucet and channel setup run behind it.
  createApp().listen(PORT, HOST, () =>
    console.log(`[server] compound-light listening on http://${HOST}:${PORT} ` +
      `(bootstrap progress at /api/health)`));
}
