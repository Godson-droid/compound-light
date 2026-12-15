import { test } from 'node:test';
import assert from 'node:assert';
import {
  makeDevice, signDeviceReading, makeDeviceVerifier, verifyDeviceReading,
  cloneDeviceVerifier, snapshotDevice, restoreDevice, devicePublicInfo,
  devicePayload, hashDeviceReading, publicKeyFromSpkiBase64,
} from '../src/meter-device.mjs';

const flats = [
  { id: 'A', on: true, loadBand: 2 },
  { id: 'B', on: false, loadBand: 1 },
  { id: 'C', on: true, loadBand: 3 },
];
const baseMs = 1765800000000; // fixed simulated clock, one minute spacing

function setup(algorithm = 'ed25519') {
  const device = makeDevice('lekki-compound-1', 'phone-meter-1', algorithm);
  const info = devicePublicInfo(device);
  const verifier = makeDeviceVerifier({
    compoundId: info.compoundId, deviceId: info.deviceId, algorithm: info.algorithm,
    publicKey: publicKeyFromSpkiBase64(info.publicKeySpkiBase64),
  });
  return { device, info, verifier };
}
function signAt(device, i, extra = {}) {
  return signDeviceReading(device, {
    generatorOn: true, litresUsed: 0.133, flats,
    timestampMs: baseMs + i * 60000, vibrationMilli: 420, lux: -1, ...extra,
  });
}
function tenHonest(algorithm) {
  const s = setup(algorithm);
  const readings = [];
  for (let i = 0; i < 10; i++) {
    const r = signAt(s.device, i);
    readings.push(r);
    assert.equal(verifyDeviceReading(s.verifier, r).ok, true);
  }
  return { ...s, readings, snap: snapshotDevice(s.device) };
}

test('canonical payload matches the phone and firmware string', () => {
  const { device } = setup();
  const r = signAt(device, 0);
  assert.equal(devicePayload(r),
    `CLM1|lekki-compound-1|phone-meter-1|1|1|${baseMs}|1|0.133|A:2,B:0,C:3|420|-1|GENESIS`);
});

test('ten honest signed minutes verify in sequence', () => {
  const { readings, verifier } = tenHonest();
  assert.equal(readings.length, 10);
  assert.equal(verifier.lastSeq, 10);
  assert.equal(verifier.lastHash, readings[9].hash);
});

test('replay of minute ten refused', () => {
  const { readings, verifier } = tenHonest();
  assert.equal(verifyDeviceReading(cloneDeviceVerifier(verifier), readings[9]).reason,
    'replay refused');
});

test('tampered litres refused, with or without a recomputed hash', () => {
  const { device, verifier, snap } = tenHonest();
  restoreDevice(device, snap);
  const r = signAt(device, 10);
  assert.equal(verifyDeviceReading(cloneDeviceVerifier(verifier),
    { ...r, litresUsed: 9.9 }).reason, 'reading tampered');
  const rehashed = { ...r, litresUsed: 9.9 };
  rehashed.hash = hashDeviceReading(rehashed);
  assert.equal(verifyDeviceReading(cloneDeviceVerifier(verifier), rehashed).reason,
    'bad device signature');
});

test('forged device key refused even with perfect fields', () => {
  const { info, verifier, snap } = tenHonest();
  const forged = makeDevice(info.compoundId, info.deviceId);
  restoreDevice(forged, snap);
  assert.equal(verifyDeviceReading(cloneDeviceVerifier(verifier), signAt(forged, 10)).reason,
    'bad device signature');
});

test('skipped minute refused', () => {
  const { device, verifier, snap } = tenHonest();
  restoreDevice(device, snap);
  signAt(device, 10);
  assert.equal(verifyDeviceReading(cloneDeviceVerifier(verifier), signAt(device, 11)).reason,
    'skipped minute refused');
});

test('clock rollback refused even when validly signed', () => {
  const { device, verifier, snap, readings } = tenHonest();
  restoreDevice(device, snap);
  const r = signAt(device, 10, { timestampMs: readings[9].timestampMs - 3600000 });
  assert.equal(verifyDeviceReading(cloneDeviceVerifier(verifier), r).reason,
    'clock rollback refused');
});

test('absent flat flipped on refused even with a recomputed hash', () => {
  const { device, verifier, snap } = tenHonest();
  restoreDevice(device, snap);
  const r = signAt(device, 10);
  const evil = { ...r, flats: r.flats.map(f => (f.id === 'B' ? { ...f, on: true, loadBand: 3 } : f)) };
  evil.hash = hashDeviceReading(evil);
  assert.equal(verifyDeviceReading(cloneDeviceVerifier(verifier), evil).reason,
    'bad device signature');
});

test('refused attacks do not wedge the honest chain', () => {
  const { device, verifier, snap, readings } = tenHonest();
  verifyDeviceReading(verifier, readings[9]); // replay attempt
  restoreDevice(device, snap);
  assert.equal(verifyDeviceReading(verifier, signAt(device, 10)).ok, true);
});

test('ecdsa p256 path used by ESP32 and browser fallback verifies', () => {
  const { readings, verifier } = tenHonest('ecdsa-p256');
  assert.equal(readings[0].signature.length, 128); // raw r||s, 64 bytes hex
  assert.equal(verifier.lastSeq, 10);
});

test('public info carries no private key and fingerprint is stable', () => {
  const { device, info } = setup();
  assert.equal(JSON.stringify(info).includes('PRIVATE'), false);
  assert.equal(devicePublicInfo(device).fingerprintSha256, info.fingerprintSha256);
  assert.match(info.fingerprintSha256, /^[0-9a-f]{64}$/);
});

test('malformed readings refused without throwing', () => {
  const { verifier } = setup();
  for (const bad of [null, {}, { version: 'CLM1' }, 'x', 42]) {
    assert.equal(verifyDeviceReading(verifier, bad).ok, false);
  }
});

test('fuel claimed while generator off refused', () => {
  const { device, verifier } = setup();
  const r = signAt(device, 0, { generatorOn: false, litresUsed: 2 });
  assert.equal(verifyDeviceReading(verifier, r).reason, 'fuel claimed while off');
});

test('webcrypto signed reading verifies in node, as the phone page produces', async () => {
  // Same calls web/meter.html makes: non extractable key, CLM1 payload,
  // hex signature, SPKI public key pinned in the verifier.
  for (const algorithm of ['ed25519', 'ecdsa-p256']) {
    const params = algorithm === 'ed25519'
      ? { name: 'Ed25519' } : { name: 'ECDSA', namedCurve: 'P-256' };
    const signParams = algorithm === 'ed25519'
      ? { name: 'Ed25519' } : { name: 'ECDSA', hash: 'SHA-256' };
    const pair = await crypto.subtle.generateKey(params, false, ['sign', 'verify']);
    await assert.rejects(crypto.subtle.exportKey('pkcs8', pair.privateKey));
    const spki = Buffer.from(await crypto.subtle.exportKey('spki', pair.publicKey));
    const verifier = makeDeviceVerifier({
      compoundId: 'lekki-compound-1', deviceId: 'phone-meter-1', algorithm,
      publicKey: publicKeyFromSpkiBase64(spki.toString('base64')),
    });
    const r = {
      version: 'CLM1', compoundId: 'lekki-compound-1', deviceId: 'phone-meter-1',
      algorithm, seq: 1, minute: 1, timestampMs: baseMs, generatorOn: true,
      litresUsed: 0.133, flats, vibrationMilli: 420, lux: -1, prevHash: 'GENESIS',
    };
    r.hash = hashDeviceReading(r);
    const sig = await crypto.subtle.sign(signParams, pair.privateKey,
      new TextEncoder().encode(devicePayload(r)));
    r.signature = Buffer.from(sig).toString('hex');
    assert.equal(verifyDeviceReading(verifier, r).ok, true, algorithm);
  }
});
