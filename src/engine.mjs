// Compound Light core engine.
// Shared generator cost allocation: capped Fiber hold per flat, minute ticks
// split by load band among flats switched on, grid return releases holds.
// Pure logic, no I/O. Amounts are integer kobo-equivalent units (display ₦ = units/100
// in the demo scale where 1 CKB testnet = ₦100; engine itself is unit agnostic).

export class CompoundLight {
  constructor({ minuteCost, flats, fuelLitres = 0, fuelPricePerLitre = 0 }) {
    if (!Number.isInteger(minuteCost) || minuteCost <= 0) throw new Error("minuteCost must be positive integer");
    this.minuteCost = minuteCost;
    this.fuelLitres = fuelLitres;
    this.fuelPricePerLitre = fuelPricePerLitre;
    this.flats = new Map();
    for (const f of flats) {
      if (!f.id || !(f.loadBand > 0)) throw new Error("flat needs id and positive loadBand");
      this.flats.set(f.id, {
        id: f.id, name: f.name || f.id, loadBand: f.loadBand,
        cap: 0, holdState: "none", // none | held | settled | released
        on: false, spent: 0, ticks: 0, arrears: false,
      });
    }
    this.state = "idle"; // idle | running | grid-returned | ended
    this.minute = 0;
    this.seenTickIds = new Set();
    this.ledger = []; // {minute, flatId, amount, tickId}
    this.events = [];
  }

  log(type, detail) { this.events.push({ minute: this.minute, type, ...detail }); }

  // Resident authorises a capped hold for the window. Manager cannot settle
  // it: the preimage stays with the meter service (see settleHold guard).
  placeHold(flatId, cap) {
    const f = this.mustFlat(flatId);
    if (this.state !== "idle" && this.state !== "running") throw new Error("window closed");
    if (!Number.isInteger(cap) || cap <= 0) throw new Error("cap must be positive integer");
    if (f.holdState === "held") throw new Error("hold already placed");
    f.cap = cap; f.holdState = "held";
    this.log("hold-placed", { flatId, cap });
    return f;
  }

  switchOn(flatId) {
    const f = this.mustFlat(flatId);
    if (f.holdState !== "held") throw new Error("no held cap: flat cannot switch on");
    if (f.spent >= f.cap) throw new Error("cap reached");
    f.on = true; this.log("switch-on", { flatId });
  }

  switchOff(flatId) {
    const f = this.mustFlat(flatId);
    f.on = false; this.log("switch-off", { flatId });
  }

  startGenerator() {
    if (this.state !== "idle") throw new Error("generator already started");
    this.state = "running"; this.log("generator-started", {});
  }

  // One minute of generator run. Splits minuteCost among flats switched on,
  // weighted by load band, integer units with largest remainder. A flat at
  // its cap is cut off and pays nothing further. Replay of a tickId refused.
  tick(tickId) {
    if (this.state !== "running") throw new Error("generator not running");
    if (!tickId) throw new Error("tickId required");
    if (this.seenTickIds.has(tickId)) throw new Error(`replay refused: tick ${tickId} already applied`);
    this.seenTickIds.add(tickId);
    this.minute += 1;

    const active = [...this.flats.values()].filter(f => f.on && f.holdState === "held" && f.spent < f.cap);
    const charges = [];
    if (active.length === 0) {
      this.log("tick-no-active-flats", { tickId });
      return charges;
    }
    const totalWeight = active.reduce((s, f) => s + f.loadBand, 0);
    let assigned = 0;
    const shares = active.map(f => {
      const exact = this.minuteCost * f.loadBand / totalWeight;
      const base = Math.floor(exact);
      assigned += base;
      return { f, base, frac: exact - base };
    });
    shares.sort((a, b) => b.frac - a.frac);
    for (let i = 0; assigned < this.minuteCost; i = (i + 1) % shares.length) {
      shares[i].base += 1; assigned += 1;
    }
    for (const { f, base } of shares) {
      const room = f.cap - f.spent;
      const amount = Math.min(base, room);
      if (amount > 0) {
        f.spent += amount; f.ticks += 1;
        const entry = { minute: this.minute, flatId: f.id, amount, tickId: `${tickId}:${f.id}` };
        this.ledger.push(entry); charges.push(entry);
      }
      if (f.spent >= f.cap && f.on) {
        f.on = false;
        this.log("cap-hit-cutoff", { flatId: f.id, cap: f.cap, spent: f.spent });
      }
    }
    const litresPerMinute = this.fuelPricePerLitre > 0
      ? this.minuteCost / this.fuelPricePerLitre : 0;
    this.fuelLitres = Math.max(0, this.fuelLitres - litresPerMinute);
    return charges;
  }

  // Grid returns: billing stops at once, every held cap is released unused.
  gridReturn() {
    if (this.state !== "running") throw new Error("generator not running");
    this.state = "grid-returned";
    const released = [];
    for (const f of this.flats.values()) {
      f.on = false;
      if (f.holdState === "held") {
        f.holdState = "released";
        released.push({ flatId: f.id, releasedCap: f.cap, spent: f.spent });
      }
    }
    this.log("grid-returned", { released: released.map(r => r.flatId) });
    return released;
  }

  endWindow() {
    if (this.state === "ended") throw new Error("window already ended");
    const released = [];
    for (const f of this.flats.values()) {
      f.on = false;
      if (f.holdState === "held") {
        f.holdState = "released";
        released.push({ flatId: f.id, releasedCap: f.cap, spent: f.spent });
      }
    }
    this.state = "ended";
    this.log("window-ended", {});
    return released;
  }

  // Hold settlement is only for proven arrears and only by the meter service
  // revealing the preimage. The manager role can never settle early, and a
  // hold can settle at most once.
  settleHold(flatId, { byRole, arrearsProven }) {
    const f = this.mustFlat(flatId);
    if (byRole === "manager") throw new Error("manager cannot settle held funds");
    if (!arrearsProven) throw new Error("no proven arrears: hold must be released, not settled");
    if (f.holdState === "settled") throw new Error("double settle refused: hold already settled");
    if (f.holdState !== "held") throw new Error(`hold not held (state ${f.holdState})`);
    f.holdState = "settled"; f.on = false; f.arrears = true;
    this.log("hold-settled-arrears", { flatId, cap: f.cap });
    return { flatId, settledCap: f.cap };
  }

  releaseHold(flatId) {
    const f = this.mustFlat(flatId);
    if (f.holdState === "settled") throw new Error("settled hold cannot be released");
    if (f.holdState !== "held") throw new Error(`hold not held (state ${f.holdState})`);
    f.holdState = "released"; f.on = false;
    this.log("hold-released", { flatId, cap: f.cap, spent: f.spent });
    return { flatId, releasedCap: f.cap, spent: f.spent };
  }

  mustFlat(id) {
    const f = this.flats.get(id);
    if (!f) throw new Error(`unknown flat ${id}`);
    return f;
  }

  summary() {
    const flats = [...this.flats.values()].map(f => ({ ...f }));
    return {
      state: this.state, minute: this.minute,
      totalSpent: flats.reduce((s, f) => s + f.spent, 0),
      totalTicks: flats.reduce((s, f) => s + f.ticks, 0),
      fuelLitres: Math.round(this.fuelLitres * 100) / 100,
      flats,
    };
  }
}

// Cost comparison: flat levy (every flat pays equal monthly share whether
// present or not) versus Compound Light pay per minute used.
export function levyComparison({ flats, minuteCost, minutesRun, presentMinutes }) {
  const totalCost = minuteCost * minutesRun;
  const levyEach = Math.ceil(totalCost / flats.length);
  return flats.map((f, i) => {
    const used = presentMinutes[i] || 0;
    const totalWeightAll = flats.reduce((s, x) => s + x.loadBand, 0);
    const payPerUse = Math.round(totalCost * (used / minutesRun) * (f.loadBand / totalWeightAll)
      * (flats.length / Math.max(1, flats.filter((_, j) => (presentMinutes[j] || 0) > 0).length)));
    return { flatId: f.id, flatLevy: levyEach, payPerUseApprox: payPerUse, presentMinutes: used };
  });
}
