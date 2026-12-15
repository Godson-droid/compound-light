import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// Isolate from any live local stack: probe unused RPC ports so
// readiness is genuinely false during the bootstrap-gate test.
process.env.HUB_RPC_PORT = "18227";
process.env.RESIDENTS_RPC_PORT = "18337";
const { createApp, HOST } = await import("../server/server.mjs");

// Render bootstrap contract: HTTP binds 0.0.0.0:$PORT immediately,
// /api/health is 200 with bootstrap progress while faucet/channel run
// in the background, and sessions gate with 503 until ready.

test("server defaults to binding all interfaces", () => {
  assert.equal(HOST, "0.0.0.0");
  const src = readFileSync(new URL("../server/server.mjs", import.meta.url), "utf8");
  assert.ok(src.includes("listen(PORT, HOST"), "listen uses HOST");
  assert.ok(!src.includes('listen(PORT, "127.0.0.1"'), "no loopback-only bind");
});

test("entrypoint starts HTTP before bootstrap, both to stdout", () => {
  const entry = readFileSync(new URL("../deploy/entrypoint.sh", import.meta.url), "utf8");
  const serverAt = entry.indexOf("node server/server.mjs");
  const bootAt = entry.indexOf("deploy/bootstrap.py run");
  assert.ok(serverAt >= 0 && bootAt > serverAt, "server binds before bootstrap");
  assert.ok(entry.includes('HOST="${HOST:-0.0.0.0}"'));
  assert.ok(!entry.includes("bootstrap.py setup"), "no synchronous setup before bind");
  assert.ok(!entry.includes(">> run/server.log"), "server logs reach host stdout");
  assert.ok(!entry.includes(">> run/bootstrap.log"), "bootstrap logs reach host stdout");
});

test("bootstrap stages log, time out and retry", () => {
  const boot = readFileSync(new URL("../deploy/bootstrap.py", import.meta.url), "utf8");
  for (const stage of ["starting", "setup", "faucet", "nodes", "channel", "ready", "failed"])
    assert.ok(boot.includes(`"${stage}"`), `stage ${stage} reported`);
  assert.ok(boot.includes("bootstrap-status.json"), "progress file for /api/health");
  assert.ok(boot.includes("FAUCET_ATTEMPTS") && boot.includes("FAUCET_TIMEOUT_S"));
  assert.ok(boot.includes("CHANNEL_DEADLINE_S"), "channel wait has a deadline");
  assert.ok(boot.includes("os.replace"), "status writes are atomic");
  assert.ok(boot.includes('unhx(ready["local_balance"])'),
    "hex channel balance parsed as hex, not decimal");
  assert.ok(boot.includes("start_or_adopt"),
    "bootstrap restart adopts running nodes instead of store LOCK clash");
  const docker = readFileSync(new URL("../Dockerfile", import.meta.url), "utf8");
  assert.ok(docker.includes("HOST=0.0.0.0"));
});

test("health answers 200 with progress while bootstrapping; session gates 503", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cl-boot-"));
  const statusPath = join(dir, "bootstrap-status.json");
  writeFileSync(statusPath, JSON.stringify({
    stage: "faucet", detail: "claiming testnet CKB for hub + residents",
    elapsed_s: 12.3,
  }));
  const app = createApp({ bootstrapStatusPath: statusPath });
  await new Promise(r => app.listen(0, "0.0.0.0", r));
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    const page = await fetch(base + "/");
    assert.equal(page.status, 200, "page serves during bootstrap");
    const health = await (await fetch(base + "/api/health")).json();
    assert.equal(health.ok, true, "liveness ok during bootstrap");
    assert.equal(health.ready, false);
    assert.equal(health.bootstrap.stage, "faucet");
    assert.match(health.bootstrap.detail, /claiming testnet CKB/);
    assert.deepEqual(Object.keys(health.nodes).sort(), ["hub", "residents"]);
    const sess = await fetch(base + "/api/session", {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    });
    assert.equal(sess.status, 503, "session gated until ready");
    const body = await sess.json();
    assert.match(body.error, /warming up \(faucet/);
    assert.equal(body.bootstrap.stage, "faucet");
  } finally {
    await new Promise(r => app.close(r));
  }
});
