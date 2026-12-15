// Hardware meter prototype evidence run.
//
// Generates a device key the way the phone page and the ESP32 sketch do,
// signs ten minute readings, then attacks the chain six ways. Every attack
// reading is built to pass every check except the one it targets, so a
// refusal proves that specific defence works rather than an earlier check
// catching it by accident. Writes evidence/meter-device.json and exits
// non zero if any honest reading is refused or any attack is accepted.
//
// Simulated: the device, its clock and its sensor values. Real: the keys,
// signatures, hash chain and every refusal below.
import { writeFileSync } from 'node:fs';
import {
  makeDevice, signDeviceReading, makeDeviceVerifier, verifyDeviceReading,
  cloneDeviceVerifier, snapshotDevice, restoreDevice, devicePublicInfo,
  hashDeviceReading, publicKeyFromSpkiBase64,
} from '../src/meter-device.mjs';

// Flat B is absent for the whole run. The absent flat attack flips B on.
const flats = [
  { id: 'A', on: true, loadBand: 2 },
  { id: 'B', on: false, loadBand: 1 },
  { id: 'C', on: true, loadBand: 3 },
];
const litresPerMinute = 0.133;

// Ten simulated minutes ending at the current minute, so no reading is
// stamped in the future. The clock is simulated; the spacing is one minute.
const baseMs = Math.floor(Date.now() / 60000) * 60000 - 9 * 60000;
const minuteMs = i => baseMs + i * 60000;

const device = makeDevice('lekki-compound-1', 'phone-meter-1', 'ed25519');
const info = devicePublicInfo(device);
// Pin the verifier from exported public material only, as provisioning would.
const verifier = makeDeviceVerifier({
  compoundId: info.compoundId,
  deviceId: info.deviceId,
  algorithm: info.algorithm,
  publicKey: publicKeyFromSpkiBase64(info.publicKeySpkiBase64),
});

const readings = [];
let accepted = 0;
for (let i = 0; i < 10; i++) {
  const r = signDeviceReading(device, {
    generatorOn: true,
    litresUsed: litresPerMinute,
    flats,
    timestampMs: minuteMs(i),
    vibrationMilli: 420 + i * 7, // simulated vibration proxy, milli g RMS
    lux: -1, // no ambient light sensor; -1 means unknown, signed as such
  });
  readings.push(r);
  if (verifyDeviceReading(verifier, r).ok) accepted += 1;
}
const afterTen = snapshotDevice(device);
const nextMinuteMs = minuteMs(10);

function honestNext() {
  restoreDevice(device, afterTen);
  return signDeviceReading(device, {
    generatorOn: true, litresUsed: litresPerMinute, flats,
    timestampMs: nextMinuteMs, vibrationMilli: 490, lux: -1,
  });
}

const attacks = {};
function record(name, result, expectedReason) {
  attacks[name] = {
    refused: !result.ok,
    reason: result.ok ? 'ACCEPTED' : result.reason,
    expectedReason,
    pass: !result.ok && result.reason === expectedReason,
  };
}

// 1. Replay: resubmit minute 10 exactly as accepted.
record('replay', verifyDeviceReading(cloneDeviceVerifier(verifier), readings[9]),
  'replay refused');

// 2. Tamper litres: inflate minute 11 fuel, keep the original hash. The
//    signed hash no longer matches the values.
{
  const r = honestNext();
  record('tamperLitres', verifyDeviceReading(cloneDeviceVerifier(verifier),
    { ...r, litresUsed: 9.9 }), 'reading tampered');
}

// 3. Forged key: a second device with the same compound and device ids,
//    correct sequence, chain and clock, signed by an unpinned key.
{
  const forged = makeDevice(info.compoundId, info.deviceId, 'ed25519');
  forged.seq = afterTen.seq;
  forged.minute = afterTen.minute;
  forged.prevHash = afterTen.prevHash;
  forged.lastTimestampMs = afterTen.lastTimestampMs;
  const r = signDeviceReading(forged, {
    generatorOn: true, litresUsed: litresPerMinute, flats,
    timestampMs: nextMinuteMs, vibrationMilli: 490, lux: -1,
  });
  record('forgedKey', verifyDeviceReading(cloneDeviceVerifier(verifier), r),
    'bad device signature');
}

// 4. Skipped minute: sign minutes 11 and 12, present only 12.
{
  restoreDevice(device, afterTen);
  signDeviceReading(device, {
    generatorOn: true, litresUsed: litresPerMinute, flats,
    timestampMs: nextMinuteMs, vibrationMilli: 490, lux: -1,
  });
  const r12 = signDeviceReading(device, {
    generatorOn: true, litresUsed: litresPerMinute, flats,
    timestampMs: minuteMs(11), vibrationMilli: 497, lux: -1,
  });
  record('skippedMinute', verifyDeviceReading(cloneDeviceVerifier(verifier), r12),
    'skipped minute refused');
}

// 5. Clock rollback: a validly signed minute 11 stamped an hour before
//    minute 10, as a rolled back phone or ESP32 clock would produce.
{
  restoreDevice(device, afterTen);
  const r = signDeviceReading(device, {
    generatorOn: true, litresUsed: litresPerMinute, flats,
    timestampMs: readings[9].timestampMs - 3600000, vibrationMilli: 490, lux: -1,
  });
  record('clockRollback', verifyDeviceReading(cloneDeviceVerifier(verifier), r),
    'clock rollback refused');
}

// 6. Absent flat flip: turn absent flat B on at the top load band and
//    recompute the hash, so only the signature can catch it.
{
  const r = honestNext();
  const evil = {
    ...r,
    flats: r.flats.map(f => (f.id === 'B' ? { ...f, on: true, loadBand: 3 } : f)),
  };
  evil.hash = hashDeviceReading(evil);
  record('absentFlatFlip', verifyDeviceReading(cloneDeviceVerifier(verifier), evil),
    'bad device signature');
}

// Bonus layer check: inflate litres AND recompute the hash. Still refused,
// by the signature this time. Shows the hash alone is not the defence.
{
  const r = honestNext();
  const evil = { ...r, litresUsed: 9.9 };
  evil.hash = hashDeviceReading(evil);
  record('tamperLitresRehashed', verifyDeviceReading(cloneDeviceVerifier(verifier), evil),
    'bad device signature');
}

// The honest minute 11 must still verify after every attack above, because
// refused readings never advance verifier state.
const honestAfterAttacks = verifyDeviceReading(verifier, honestNext()).ok;

// Cross algorithm check: the ESP32 and older browsers sign ECDSA P-256.
// Same payload, same chain rules, raw r||s signatures.
const esp = makeDevice('lekki-compound-1', 'esp32-meter-1', 'ecdsa-p256');
const espInfo = devicePublicInfo(esp);
const espVerifier = makeDeviceVerifier({
  compoundId: espInfo.compoundId,
  deviceId: espInfo.deviceId,
  algorithm: espInfo.algorithm,
  publicKey: publicKeyFromSpkiBase64(espInfo.publicKeySpkiBase64),
});
let espAccepted = 0;
for (let i = 0; i < 3; i++) {
  const r = signDeviceReading(esp, {
    generatorOn: true, litresUsed: litresPerMinute, flats,
    timestampMs: minuteMs(i), vibrationMilli: 0, lux: -1,
  });
  if (verifyDeviceReading(espVerifier, r).ok) espAccepted += 1;
}

const allAttacksRefused = Object.values(attacks).every(a => a.pass);
const out = {
  prototype: 'Phone or ESP32 signed meter readings, CLM1 payload extending src/meter-oracle.mjs',
  simulated: 'device, clock and sensor values in this run; no physical phone or ESP32 was measured',
  real: 'Ed25519 and ECDSA P-256 keys, signatures, SHA-256 hash chain and all refusals',
  device: info,
  minutesSigned: readings.length,
  minutesAccepted: accepted,
  firstHash: readings[0].hash,
  lastHash: readings.at(-1).hash,
  lastTimestampMs: readings.at(-1).timestampMs,
  attacks,
  allAttacksRefused,
  honestMinuteAfterAttacksAccepted: honestAfterAttacks,
  ecdsaCrossCheck: {
    device: espInfo,
    minutesSigned: 3,
    minutesAccepted: espAccepted,
    note: 'Algorithm the ESP32 sketch and the browser fallback use',
  },
  generatedAt: new Date().toISOString(),
};
writeFileSync(new URL('../evidence/meter-device.json', import.meta.url),
  JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));

if (accepted !== 10 || !allAttacksRefused || !honestAfterAttacks || espAccepted !== 3) {
  console.error('FAIL: honest reading refused or attack accepted');
  process.exit(1);
}
console.log('PASS: 10 of 10 honest minutes accepted, all attacks refused');
