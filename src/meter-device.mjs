// Device meter layer on top of src/meter-oracle.mjs.
//
// The oracle prototype signs compoundId|minute|generatorOn|litres|flats|prevHash
// with an Ed25519 key held by a simulated meter. A real meter, whether a phone
// browser or an ESP32, needs three more things in the signed payload: which
// device signed, a wall clock timestamp so clock rollback is visible, and the
// raw sensor proxies the reading was derived from, so they cannot be swapped
// after signing. That is the CLM1 payload below. The flats encoding, litres
// formatting, SHA-256 hash chain and hex signature are kept identical in
// spirit to the oracle, so a verifier can accept both shapes by version.
//
// Two signature algorithms are supported because the hardware differs:
//   ed25519    Node and newer browsers (WebCrypto). Preferred where available.
//   ecdsa-p256 Older browsers and the ESP32, whose mbedTLS has no Ed25519.
//              Signatures are raw r||s (IEEE P1363), matching WebCrypto and
//              the firmware sketch, never DER.
//
// A signature proves the pinned device key signed these exact values. It does
// not prove the values were true. See docs/hardware-meter.md.
import {
  generateKeyPairSync, sign, verify, createHash, createPublicKey,
} from 'node:crypto';

export const ALGORITHMS = ['ed25519', 'ecdsa-p256'];
export const GENESIS = 'GENESIS';

function checkId(name, value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(value) || value.includes('|')) {
    throw new TypeError(`${name} must be a plain identifier without a pipe character`);
  }
}

export function makeDevice(compoundId, deviceId, algorithm = 'ed25519') {
  checkId('compoundId', compoundId);
  checkId('deviceId', deviceId);
  if (!ALGORITHMS.includes(algorithm)) throw new TypeError(`unknown algorithm ${algorithm}`);
  const { publicKey, privateKey } = algorithm === 'ed25519'
    ? generateKeyPairSync('ed25519')
    : generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return {
    compoundId, deviceId, algorithm, publicKey, privateKey,
    seq: 0, minute: 0, prevHash: GENESIS, lastTimestampMs: 0,
  };
}

// Public key material safe to pin and publish. Never includes the private key.
export function devicePublicInfo(device) {
  const spki = device.publicKey.export({ type: 'spki', format: 'der' });
  return {
    compoundId: device.compoundId,
    deviceId: device.deviceId,
    algorithm: device.algorithm,
    publicKeySpkiBase64: spki.toString('base64'),
    fingerprintSha256: createHash('sha256').update(spki).digest('hex'),
  };
}

export function publicKeyFromSpkiBase64(base64) {
  return createPublicKey({ key: Buffer.from(base64, 'base64'), type: 'spki', format: 'der' });
}

// Snapshot and restore the mutable chain state. The verifier script uses this
// to branch attack readings off one honest chain without disturbing it. A real
// device persists exactly these fields (IndexedDB on the phone, NVS on ESP32).
export function snapshotDevice(device) {
  const { seq, minute, prevHash, lastTimestampMs } = device;
  return { seq, minute, prevHash, lastTimestampMs };
}
export function restoreDevice(device, snap) {
  Object.assign(device, snap);
  return device;
}

function flatsField(flats) {
  return flats.map(f => `${f.id}:${f.on ? f.loadBand : 0}`).join(',');
}

// Canonical signed payload. The phone page and the ESP32 sketch build this
// exact string; change it here and both must change with it.
export function devicePayload(r) {
  return [
    'CLM1', r.compoundId, r.deviceId, r.seq, r.minute, r.timestampMs,
    r.generatorOn ? 1 : 0, Number(r.litresUsed).toFixed(3), flatsField(r.flats),
    Math.round(r.vibrationMilli ?? 0), Math.round(r.lux ?? -1), r.prevHash,
  ].join('|');
}

export function hashDeviceReading(r) {
  return createHash('sha256').update(devicePayload(r)).digest('hex');
}

function signPayload(algorithm, privateKey, payload) {
  const data = Buffer.from(payload);
  return algorithm === 'ed25519'
    ? sign(null, data, privateKey)
    : sign('sha256', data, { key: privateKey, dsaEncoding: 'ieee-p1363' });
}

function verifyPayload(algorithm, publicKey, payload, signatureHex) {
  const data = Buffer.from(payload);
  const sig = Buffer.from(signatureHex, 'hex');
  return algorithm === 'ed25519'
    ? verify(null, data, publicKey, sig)
    : verify('sha256', data, { key: publicKey, dsaEncoding: 'ieee-p1363' }, sig);
}

// Sign the next minute. timestampMs is supplied by the caller because a phone
// or ESP32 clock is exactly what an attacker may roll back; the verifier, not
// the signer, is the authority that refuses a rollback. Honest callers pass
// Date.now() or NTP time.
export function signDeviceReading(device, {
  generatorOn, litresUsed, flats, timestampMs,
  vibrationMilli = 0, lux = -1,
}) {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    throw new TypeError('timestampMs must be a positive epoch millisecond value');
  }
  if (!Number.isFinite(litresUsed) || litresUsed < 0) {
    throw new TypeError('litresUsed must be a finite number at or above zero');
  }
  if (!Array.isArray(flats) || flats.length === 0) throw new TypeError('flats must be a non empty array');
  for (const f of flats) checkId('flat id', f.id);

  device.seq += 1;
  device.minute += 1;
  const r = {
    version: 'CLM1',
    compoundId: device.compoundId,
    deviceId: device.deviceId,
    algorithm: device.algorithm,
    seq: device.seq,
    minute: device.minute,
    timestampMs: Math.round(timestampMs),
    generatorOn: Boolean(generatorOn),
    litresUsed,
    flats: flats.map(f => ({ id: f.id, on: Boolean(f.on), loadBand: f.loadBand })),
    vibrationMilli: Math.round(vibrationMilli),
    lux: Math.round(lux),
    prevHash: device.prevHash,
  };
  r.hash = hashDeviceReading(r);
  r.signature = signPayload(device.algorithm, device.privateKey, devicePayload(r)).toString('hex');
  device.prevHash = r.hash;
  device.lastTimestampMs = r.timestampMs;
  return r;
}

// The verifier pins one compound, one device and one public key, provisioned
// out of band. A reading signed by any other key is a forgery even if every
// other field is perfect.
export function makeDeviceVerifier({ compoundId, deviceId, algorithm, publicKey }) {
  if (!ALGORITHMS.includes(algorithm)) throw new TypeError(`unknown algorithm ${algorithm}`);
  return {
    compoundId, deviceId, algorithm, publicKey,
    lastSeq: 0, lastMinute: 0, lastHash: GENESIS, lastTimestampMs: 0,
    seen: new Set(),
  };
}

export function cloneDeviceVerifier(v) {
  return { ...v, seen: new Set(v.seen) };
}

// Returns {ok:true} or {ok:false, reason}. Never throws on bad input, and a
// refused reading never advances verifier state, so one attack cannot wedge
// the honest chain that follows it.
export function verifyDeviceReading(v, r) {
  try {
    if (!r || typeof r !== 'object') return { ok: false, reason: 'malformed reading' };
    if (r.version !== 'CLM1') return { ok: false, reason: 'unknown reading version' };
    if (r.compoundId !== v.compoundId) return { ok: false, reason: 'wrong compound' };
    if (r.deviceId !== v.deviceId) return { ok: false, reason: 'wrong device' };
    if (r.algorithm !== v.algorithm) return { ok: false, reason: 'wrong signature algorithm' };
    if (typeof r.hash !== 'string' || typeof r.signature !== 'string') {
      return { ok: false, reason: 'malformed reading' };
    }
    if (v.seen.has(r.hash)) return { ok: false, reason: 'replay refused' };
    if (r.seq !== v.lastSeq + 1 || r.minute !== v.lastMinute + 1) {
      return { ok: false, reason: 'skipped minute refused' };
    }
    if (r.prevHash !== v.lastHash) return { ok: false, reason: 'chain broken' };
    if (!Number.isFinite(r.timestampMs) || r.timestampMs <= v.lastTimestampMs) {
      return { ok: false, reason: 'clock rollback refused' };
    }
    if (!Number.isFinite(r.litresUsed) || r.litresUsed < 0) {
      return { ok: false, reason: 'malformed reading' };
    }
    if (!Array.isArray(r.flats) || r.flats.length === 0) {
      return { ok: false, reason: 'malformed reading' };
    }
    if (hashDeviceReading(r) !== r.hash) return { ok: false, reason: 'reading tampered' };
    if (!verifyPayload(v.algorithm, v.publicKey, devicePayload(r), r.signature)) {
      return { ok: false, reason: 'bad device signature' };
    }
    if (!r.generatorOn && r.litresUsed > 0) return { ok: false, reason: 'fuel claimed while off' };
    v.seen.add(r.hash);
    v.lastSeq = r.seq;
    v.lastMinute = r.minute;
    v.lastHash = r.hash;
    v.lastTimestampMs = r.timestampMs;
    return { ok: true };
  } catch {
    return { ok: false, reason: 'malformed reading' };
  }
}
