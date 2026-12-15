import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RateLimiter, RPC, FLAT_IDS } from "../server/server.mjs";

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
