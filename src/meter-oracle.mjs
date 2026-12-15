// Signed meter oracle prototype. The generator meter holds an Ed25519 key.
// Each minute reading is signed and hash chained to the previous reading.
// The billing engine only ticks on a verified, fresh, in sequence reading.
// A manager who edits litres, replays a minute, or forges a reading is refused.
import { generateKeyPairSync, sign, verify, createHash } from 'node:crypto';

export function makeMeter(compoundId) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { compoundId, publicKey, privateKey, minute: 0, prevHash: 'GENESIS' };
}

function payload(r) {
  return [r.compoundId, r.minute, r.generatorOn ? 1 : 0, r.litresUsed.toFixed(3),
    r.flats.map(f => `${f.id}:${f.on ? f.loadBand : 0}`).join(','), r.prevHash].join('|');
}
export function hashReading(r) {
  return createHash('sha256').update(payload(r)).digest('hex');
}

export function signReading(meter, { generatorOn, litresUsed, flats }) {
  meter.minute += 1;
  const r = { compoundId: meter.compoundId, minute: meter.minute, generatorOn,
    litresUsed, flats, prevHash: meter.prevHash };
  r.hash = hashReading(r);
  r.signature = sign(null, Buffer.from(payload(r)), meter.privateKey).toString('hex');
  meter.prevHash = r.hash;
  return r;
}

export function makeVerifier(compoundId, publicKey) {
  return { compoundId, publicKey, lastMinute: 0, lastHash: 'GENESIS', seen: new Set() };
}

// Returns {ok:true} or {ok:false, reason}. Never throws on bad input.
export function verifyReading(v, r) {
  try {
    if (!r || r.compoundId !== v.compoundId) return { ok: false, reason: 'wrong compound' };
    if (v.seen.has(r.hash)) return { ok: false, reason: 'replay refused' };
    if (r.minute !== v.lastMinute + 1) return { ok: false, reason: 'minute gap or stale' };
    if (r.prevHash !== v.lastHash) return { ok: false, reason: 'chain broken' };
    if (hashReading(r) !== r.hash) return { ok: false, reason: 'reading tampered' };
    const sigOk = verify(null, Buffer.from(payload(r)), v.publicKey, Buffer.from(r.signature, 'hex'));
    if (!sigOk) return { ok: false, reason: 'bad meter signature' };
    if (!r.generatorOn && r.litresUsed > 0) return { ok: false, reason: 'fuel claimed while off' };
    v.seen.add(r.hash); v.lastMinute = r.minute; v.lastHash = r.hash;
    return { ok: true };
  } catch { return { ok: false, reason: 'malformed reading' }; }
}
