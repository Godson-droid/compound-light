import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.HUB_RPC_PORT = "18227";
process.env.RESIDENTS_RPC_PORT = "18337";
const { RateLimiter, RPC, FLAT_IDS, createApp, STATIC_ROUTES } =
  await import("../server/server.mjs");

test("rate limiter allows up to limit then refuses", () => {
  const rl = new RateLimiter(3, 60_000);
  assert.equal(rl.allow("1.2.3.4", 1000), true);
  assert.equal(rl.allow("1.2.3.4", 2000), true);
  assert.equal(rl.allow("1.2.3.4", 3000), true);
  assert.equal(rl.allow("1.2.3.4", 4000), false);
  assert.equal(rl.allow("5.6.7.8", 4000), true);
  assert.equal(rl.allow("1.2.3.4", 1000 + 60_001), true);
});

test("page uses live API and contains no fake hashes", () => {
  const html = readFileSync(new URL("../web/index.html", import.meta.url), "utf8");
  assert.ok(!html.includes("fakeHash"), "no fake hash generator");
  assert.ok(html.includes("/api/session") && html.includes("/api/start"));
  assert.ok(html.includes("/api/toggle") && html.includes("/api/grid"));
  assert.ok(html.includes("LIVE on Fiber testnet"));
  assert.ok(!html.includes("Browser simulation"), "simulation claim removed");
});

test("server caps amounts, minutes and sessions", () => {
  const src = readFileSync(new URL("../server/server.mjs", import.meta.url), "utf8");
  assert.ok(src.includes("MAX_MINUTES = 12"));
  assert.ok(src.includes("MAX_SESSIONS_PER_DAY = 60"));
  assert.ok(src.includes("SESSION_TTL_MS"));
  assert.ok(src.includes('gridReturn("session expired")'), "expiry auto releases holds");
  assert.ok(!src.includes("preimage: v.preimage") && !src.includes("preimage: h.preimage"),
    "preimages never leave the server");
});

test("slim two node architecture keeps three flat accounts", () => {
  assert.deepEqual(Object.keys(RPC).sort(), ["hub", "residents"]);
  assert.deepEqual(FLAT_IDS, ["flat-a", "flat-b", "flat-c"]);
  const src = readFileSync(new URL("../server/server.mjs", import.meta.url), "utf8");
  assert.ok(!src.includes('rpc(flat,'), "holds paid from residents node");
  assert.ok(!src.includes("rpc(ch.flatId"), "ticks paid from residents node");
  const boot = readFileSync(new URL("../deploy/bootstrap.py", import.meta.url), "utf8");
  assert.ok(boot.includes('"residents"') && !boot.includes('"flat-b":'));
  assert.ok(boot.includes("sync_network_graph: false"));
  const entry = readFileSync(new URL("../deploy/entrypoint.sh", import.meta.url), "utf8");
  assert.ok(entry.includes("deploy/bootstrap.py run"), "bootstrap orchestrates nodes");
  assert.ok(entry.includes("max-old-space-size=32"));
});

test("static routes serve index, survey, meter and favicon", async () => {
  const app = createApp();
  await new Promise(r => app.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    for (const path of Object.keys(STATIC_ROUTES)) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, `${path} serves`);
      assert.match(res.headers.get("content-type"), /text\/html/);
      assert.match(await res.text(), /Compound Light/);
    }
    for (const path of ["/favicon.ico", "/favicon.svg"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, `${path} serves`);
      assert.match(res.headers.get("content-type"), /image\/svg\+xml/);
      assert.match(await res.text(), /<svg/);
    }
    const missing = await fetch(base + "/no-such-page");
    assert.equal(missing.status, 404);
  } finally {
    await new Promise(r => app.close(r));
  }
});

test("missing static file in a slim bundle answers 404, never 500 ENOENT", async () => {
  const emptyWeb = mkdtempSync(join(tmpdir(), "cl-web-"));
  const app = createApp({ webRoot: emptyWeb });
  await new Promise(r => app.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    for (const path of ["/", "/survey", "/survey.html", "/meter", "/meter.html"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 404, `${path} is 404 when file absent`);
      const body = await res.text();
      assert.ok(!body.includes("ENOENT"), "no ENOENT leaked");
      assert.ok(!body.includes(emptyWeb), "no filesystem path leaked");
    }
    const fav = await fetch(base + "/favicon.ico");
    assert.equal(fav.status, 200, "favicon has no file dependency");
  } finally {
    await new Promise(r => app.close(r));
  }
});

test("docker image copies every static page the server routes", () => {
  for (const rel of ["../Dockerfile", "../deploy/Dockerfile"]) {
    const docker = readFileSync(new URL(rel, import.meta.url), "utf8");
    for (const page of ["web/index.html", "web/survey.html", "web/meter.html"])
      assert.ok(docker.includes(page), `${rel} copies ${page}`);
  }
});
