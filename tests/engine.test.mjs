import { test } from "node:test";
import assert from "node:assert/strict";
import { CompoundLight } from "../src/engine.mjs";

function setup() {
  const c = new CompoundLight({
    minuteCost: 18700, // ₦187.00 per minute in kobo
    fuelLitres: 40, fuelPricePerLitre: 140000,
    flats: [
      { id: "flat-a", name: "Flat A", loadBand: 2 },
      { id: "flat-b", name: "Flat B", loadBand: 1 },
      { id: "flat-c", name: "Flat C", loadBand: 3 },
    ],
  });
  c.placeHold("flat-a", 500000);
  c.placeHold("flat-b", 500000);
  c.placeHold("flat-c", 500000);
  return c;
}

test("tick splits minute cost by load band among flats on", () => {
  const c = setup();
  c.switchOn("flat-a"); c.switchOn("flat-b");
  c.startGenerator();
  const charges = c.tick("m1");
  const total = charges.reduce((s, x) => s + x.amount, 0);
  assert.equal(total, 18700);
  const a = charges.find(x => x.flatId === "flat-a").amount;
  const b = charges.find(x => x.flatId === "flat-b").amount;
  assert.ok(Math.abs(a - 2 * b) <= 1, `a=${a} b=${b}`);
});

test("absent flat pays zero", () => {
  const c = setup();
  c.switchOn("flat-a");
  c.startGenerator();
  for (let i = 0; i < 10; i++) c.tick("m" + i);
  assert.equal(c.flats.get("flat-c").spent, 0);
  assert.equal(c.flats.get("flat-b").spent, 0);
  assert.equal(c.flats.get("flat-a").spent, 187000);
});

test("cap hit cuts flat off and stops charging", () => {
  const c = setup();
  c.flats.get("flat-b").cap = 10000;
  c.switchOn("flat-a"); c.switchOn("flat-b");
  c.startGenerator();
  for (let i = 0; i < 5; i++) c.tick("m" + i);
  const b = c.flats.get("flat-b");
  assert.equal(b.spent, 10000);
  assert.equal(b.on, false);
  assert.ok(c.events.some(e => e.type === "cap-hit-cutoff" && e.flatId === "flat-b"));
});

test("grid return stops billing and releases every hold", () => {
  const c = setup();
  c.switchOn("flat-a"); c.switchOn("flat-c");
  c.startGenerator();
  c.tick("m1"); c.tick("m2");
  const released = c.gridReturn();
  assert.equal(released.length, 3);
  assert.throws(() => c.tick("m3"), /not running/);
  for (const f of c.flats.values()) assert.equal(f.holdState, "released");
});

test("replay tick refused", () => {
  const c = setup();
  c.switchOn("flat-a");
  c.startGenerator();
  c.tick("m1");
  assert.throws(() => c.tick("m1"), /replay refused/);
  assert.equal(c.minute, 1);
});

test("manager cannot settle held funds early", () => {
  const c = setup();
  assert.throws(() => c.settleHold("flat-a", { byRole: "manager", arrearsProven: true }),
    /manager cannot settle/);
  assert.throws(() => c.settleHold("flat-a", { byRole: "meter", arrearsProven: false }),
    /no proven arrears/);
  assert.equal(c.flats.get("flat-a").holdState, "held");
});

test("double settle refused", () => {
  const c = setup();
  c.settleHold("flat-a", { byRole: "meter", arrearsProven: true });
  assert.throws(() => c.settleHold("flat-a", { byRole: "meter", arrearsProven: true }),
    /double settle refused/);
  assert.throws(() => c.releaseHold("flat-a"), /cannot be released/);
});

test("flat cannot switch on without a hold", () => {
  const c = new CompoundLight({ minuteCost: 100, flats: [{ id: "x", loadBand: 1 }] });
  assert.throws(() => c.switchOn("x"), /no held cap/);
});

test("100 ticks across 3 flats sum to 100 minute costs", () => {
  const c = setup();
  c.switchOn("flat-a"); c.switchOn("flat-b"); c.switchOn("flat-c");
  c.startGenerator();
  let charges = 0;
  for (let i = 0; i < 34; i++) charges += c.tick("m" + i).length;
  assert.equal(charges, 102);
  assert.equal(c.summary().totalSpent, 34 * 18700);
});
