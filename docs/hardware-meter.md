# Hardware meter: phone prototype and ESP32 path

Compound Light bills generator minutes from signed meter readings. This note
covers the two meter devices that can produce those readings, what has
actually been proven, and what is still simulated. Short version: the
cryptography and the attack refusals are real and tested. No physical phone
or ESP32 has been measured yet, and a signature proves who signed a reading,
never that the reading was true.

## What exists

| Piece | File | State |
| --- | --- | --- |
| Oracle prototype, Ed25519, hash chained minutes | `src/meter-oracle.mjs` | Existing, tested |
| Device layer, CLM1 payload, Ed25519 and ECDSA P-256 | `src/meter-device.mjs` | New, tested |
| Attack evidence run, ten minutes plus six attacks | `scripts/verify-meter-device.mjs` | Run, output in `evidence/meter-device.json` |
| Phone as meter page | `web/meter.html` | Built, syntax checked, signing path proven against the Node verifier through WebCrypto in tests. Not yet run on a physical phone |
| ESP32 firmware sketch | `firmware/esp32-meter.ino` | Written, syntax checked against API stubs. Not compiled with the ESP32 toolchain, not flashed, not wired to a sensor |
| Tests | `tests/meter-device.test.mjs` | 14 tests, including WebCrypto interop |

## The CLM1 reading

The oracle payload was `compound|minute|generatorOn|litres|flats|prevHash`.
A real device needs three more signed fields: which device signed, a wall
clock timestamp so rollback is visible, and the sensor proxies the reading
came from so they cannot be swapped afterwards. CLM1 is:

```
CLM1|compoundId|deviceId|seq|minute|timestampMs|generatorOn|litres|flats|vibrationMilli|lux|prevHash
```

Example, flat B absent:

```
CLM1|lekki-compound-1|phone-meter-1|1|1|1765800000000|1|0.133|A:2,B:0,C:3|420|-1|GENESIS
```

Rules that matter:

- `seq` and `minute` both start at 1 and increase by exactly one. A gap is
  refused, so a withheld minute cannot be skipped over.
- `prevHash` is the SHA-256 hex of the previous payload, `GENESIS` first.
- `timestampMs` must strictly increase. A rolled back clock is refused even
  when the signature is valid.
- `litres` is formatted to exactly three decimals everywhere. The firmware
  quantises to integer milli litres before formatting, because C printf and
  JavaScript round half values differently and the signed string must match
  the string the verifier rebuilds, byte for byte.
- `lux` is `-1` when no light sensor exists. Unknown is signed as unknown,
  never invented.
- The signature is hex. Ed25519 where available, ECDSA P-256 with raw
  `r||s` signatures on the ESP32 and in browsers without WebCrypto Ed25519.

The verifier pins one compound, one device and one public key, provisioned
out of band. It checks, in order: version, compound, device, algorithm,
replay, sequence, chain, clock, hash, signature, and fuel claimed while off.
A refused reading never advances verifier state, so attacks cannot wedge the
honest chain behind them.

## Attacks proven refused

`node scripts/verify-meter-device.mjs` signs ten honest minutes, then builds
each attack to pass every check except the one it targets, so each refusal
proves that specific defence. Results land in `evidence/meter-device.json`.

| Attack | How it is built | Refusal |
| --- | --- | --- |
| Replay | Resubmit minute 10 exactly as accepted | `replay refused` |
| Tamper litres | Minute 11 fuel inflated to 9.9, original hash kept | `reading tampered` |
| Tamper litres, hash recomputed | Same inflation, attacker recomputes the hash | `bad device signature` |
| Forged key | Second device, same ids, correct sequence, chain and clock, unpinned key | `bad device signature` |
| Skipped minute | Sign minutes 11 and 12, present only 12 | `skipped minute refused` |
| Clock rollback | Validly signed minute 11 stamped an hour before minute 10 | `clock rollback refused` |
| Absent flat flip | Absent flat B turned on at band 3, hash recomputed | `bad device signature` |

After all seven, the honest minute 11 still verifies. The same run cross
checks the ECDSA P-256 path the ESP32 uses: three minutes signed and
accepted. The evidence file contains public keys and fingerprints only,
never private key material.

## Phone as meter

Open `web/meter.html` over HTTPS or on localhost. WebCrypto and motion
sensors require a secure context, so a plain HTTP address on compound wifi
will not work; that is a browser rule, not a bug to work around.

- On first open the page generates a key pair with the private key marked
  non extractable and stores the key object in IndexedDB. Page script can
  sign with it and can never read the key bytes. Ed25519 is tried first,
  ECDSA P-256 is the fallback.
- The page shows the SPKI public key and its SHA-256 fingerprint for
  pinning. Compare the fingerprint out of band before trusting readings.
  Resetting the device mints a new key and restarts the chain; the old pin
  refuses everything the new key signs, which is the correct behaviour.
- Vibration: DeviceMotion samples feed a gravity tracker; the residual
  acceleration RMS over five seconds is signed as `vibrationMilli`. It is a
  proxy that only means anything with the phone fixed to the generator
  frame. In a pocket it proves nothing, and the page says so.
- Ambient light: `AmbientLightSensor` is feature detected. Most browsers do
  not expose it, in which case lux is signed as `-1`.
- Load switches for the generator and flats A, B and C are manual claims by
  whoever holds the phone. They exist so the signing chain can be exercised
  today; they are not measurements, and the page labels them as claims.
- Sign now is for bench testing. Auto sign runs every 60 seconds while the
  page stays open. A closed page signs nothing and the chain shows a gap,
  which the verifier refuses to jump. Readings download as JSON lines, and
  the page can verify its own chain and run a three attack demo locally.

What the phone cannot prove: that it was on the generator, that the switches
matched reality, or that the person holding it was honest. Non extractable
stops key copying, not lying at the source. The phone is a bridge to real
sensing hardware, not the final meter.

## ESP32 meter

`firmware/esp32-meter.ino` targets the ESP32 Arduino core 3.x, which bundles
mbedTLS. It signs ECDSA P-256 because mbedTLS has no Ed25519.

Sensing:

- SCT-013 split core current transformers on the generator output and each
  flat feed, sampled for one second per minute, RMS after mean removal.
  A CT clamps around an insulated conductor and never touches mains copper.
  That is why it is preferred over an ACS712 module, which sits in series
  with the load and puts mains potential on the board. ACS712 remains
  possible with the right `AMPS_PER_VOLT`, output division into ADC range,
  isolation, creepage, an enclosure and a qualified electrician. The sketch
  comments spell this out.
- A flat without a CT can report its on state from a breaker auxiliary
  contact, with a configured default load band. That band is a claim, not a
  measurement, and is labelled as one.
- An SW-420 style vibration switch contributes a pulse count, signed in the
  vibration field as a proxy. It is not an accelerometer reading.
- Voltage is assumed at 230 V with a 0.9 power factor, and litres are
  estimated from load through a configurable idle plus per kWh fuel curve.
  Both are estimates. Calibrate current against a clamp meter at real loads,
  because the ESP32 ADC is approximate, and calibrate the fuel curve against
  tank dips over several runs before billing on it. A fuel flow sensor or a
  tank level sensor is the honest upgrade.

Device behaviour:

- The key is generated on first boot, stored in NVS, and the public key and
  fingerprint print to serial for pinning. NVS is not a secure element: a
  flash dump extracts the key. Production hardware should sign inside an
  ATECC608A or equivalent so the key never exists in flash.
- Sequence, minute, chain head and last timestamp persist in NVS after
  every reading, before delivery. A reboot can lose a reading but can never
  reuse its sequence number.
- Time comes from NTP, then extrapolates from `millis()` through wifi
  drops. Before the first sync the device holds minutes unsigned rather
  than signing a wrong clock. A timestamp at or behind the last signed one
  is never signed, and the verifier refuses rollback independently.
- Readings print to serial as JSON and POST to a configured URL when wifi
  is up. Undelivered readings queue in RAM, oldest first, up to two hours.
  A reboot with a non empty queue loses those minutes and the verifier sees
  a gap. The production fix is a flash backed outbox, or a signed gap
  attestation the billing engine can price explicitly. Silently accepting
  gaps would reopen the skipped minute attack, so the gap stays visible.

Before first flash: set wifi credentials and the POST URL in the config
block, confirm `AMPS_PER_VOLT` matches the fitted CT and burden resistor,
and use `BENCH_INTERVAL_MS` for bench runs so minutes arrive faster while
timestamps stay real.

## Simulated versus real

Real today: both signature algorithms, the hash chain, sequence and clock
rules, every attack refusal, the WebCrypto signing path the phone page uses
(proven against the Node verifier in tests), and the evidence run.

Simulated or unproven: the device, clock and sensor values in the evidence
run; the phone page on physical hardware, including whether a given phone
browser offers Ed25519, motion permission behaviour and background timer
throttling; the firmware on a real ESP32, including ADC calibration, CT
wiring, NTP behaviour on compound wifi and mbedTLS API details against the
installed core version. The sketch was syntax checked against stubs of those
APIs, which catches typos, not hardware truth.

## Production hardening, in order

1. Secure element signing, ATECC608A class, with a provisioning ceremony
   that pins the fingerprint on a printed label inside the enclosure.
2. Measured voltage alongside current, and a fuel flow or tank level sensor
   so litres stop being a curve fit.
3. Flash backed outbox plus a signed gap attestation, so outages price
   explicitly instead of wedging billing.
4. Server receipt time window as a second clock check, so a device clock
   that runs fast cannot pre sign future minutes.
5. Key rotation and revocation: a signed handover from old key to new, and
   a verifier side revocation list for a stolen meter.
6. Tamper evident enclosure with a switch that signs a tamper event into
   the chain.

## Commands

```
node scripts/verify-meter-device.mjs   # ten minutes, six attacks, evidence file
node --test tests/meter-device.test.mjs
npm test                               # full suite including the device tests
```
