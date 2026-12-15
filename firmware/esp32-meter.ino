// Compound Light ESP32 meter. Prototype firmware, not yet run on hardware.
//
// One signed reading per minute, CLM1 payload byte identical to
// src/meter-device.mjs and web/meter.html:
//   CLM1|compound|device|seq|minute|timestampMs|generatorOn|litres|A:2,B:0,C:3|vibrationMilli|lux|prevHash
// Signed ECDSA P-256 (raw r||s) with mbedTLS, which ships in the ESP32
// Arduino core. The core has no Ed25519, which is why this device signs
// ecdsa-p256 while the phone prefers ed25519. The verifier pins either.
//
// Sensing: SCT-013 split core current transformers, one on the generator
// output and one per flat feed. A CT clamps around an insulated conductor
// and never touches mains copper. That is the safe way to do this and the
// reason SCT-013 is preferred over an ACS712 module here: an ACS712 sits in
// series with the load, so the board carries mains potential and needs
// proper isolation, creepage and an enclosure before it goes near a
// compound. If you use ACS712 anyway, set AMPS_PER_VOLT to 10 for the 20 A
// module (100 mV per amp), divide its 2.5 V offset output down into the ADC
// range, and have a qualified electrician do the mains side.
//
// Voltage is assumed, not measured, and litres are estimated from load with
// a configurable fuel curve. Both are estimates and are labelled as such in
// docs/hardware-meter.md. Calibrate current against a clamp meter and the
// fuel curve against tank dips before billing anyone on these numbers.
//
// The private key is generated on first boot and stored in NVS. NVS is not a
// secure element: anyone with the board and a flash dump can extract it.
// Production hardware should sign inside an ATECC608A or equivalent and
// never hold the key in flash. Sequence, chain head and last timestamp are
// persisted after every reading so a reboot cannot reuse a minute.

#include <WiFi.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <esp_system.h>
#include <mbedtls/ecdsa.h>
#include <mbedtls/ecp.h>
#include <mbedtls/bignum.h>
#include <mbedtls/sha256.h>
#include <mbedtls/base64.h>
#include <time.h>
#include <vector>

// ---- configuration -------------------------------------------------------
static const char *COMPOUND_ID = "lekki-compound-1";
static const char *DEVICE_ID = "esp32-meter-1";
static const char *WIFI_SSID = "";      // fill in before flashing
static const char *WIFI_PASSWORD = "";  // fill in before flashing
static const char *POST_URL = "";       // empty: print readings to serial only

static const int FLAT_COUNT = 3;
static const char *FLAT_IDS[FLAT_COUNT] = {"A", "B", "C"};
static const int GENERATOR_CT_PIN = 34;                 // ADC1, input only pin
static const int FLAT_CT_PINS[FLAT_COUNT] = {35, 32, 33};
static const bool FLAT_CT_FITTED[FLAT_COUNT] = {true, true, true};
// If a flat has no CT, its on state comes from a breaker auxiliary contact
// or relay sense line on this pin, pulled up, closed means on. Load band
// then falls back to FLAT_DEFAULT_BAND, a claim rather than a measurement.
static const int FLAT_INPUT_PINS[FLAT_COUNT] = {25, 26, 14};
static const int FLAT_DEFAULT_BAND[FLAT_COUNT] = {2, 2, 2};
static const int VIBRATION_PIN = 27;  // SW-420 style digital vibration switch

// SCT-013-030: 30 A primary, 1 V output with internal burden resistor.
// SCT-013-000 (100 A / 50 mA, needs an external burden) or ACS712 modules
// need this constant changed to match the fitted sensor and burden.
static const float AMPS_PER_VOLT = 30.0f;
static const float GENERATOR_ON_AMPS = 0.3f;
static const float FLAT_ON_AMPS = 0.15f;
static const float ASSUMED_VOLTAGE = 230.0f;   // assumed, not measured
static const float ASSUMED_POWER_FACTOR = 0.9f;
static const float FUEL_IDLE_LITRES_PER_HOUR = 1.2f;  // calibrate per generator
static const float FUEL_LITRES_PER_KWH = 0.45f;       // calibrate per generator
static const unsigned long SAMPLE_WINDOW_MS = 1000;
// 0 signs on each NTP minute boundary. Set to e.g. 10000 for bench testing;
// timestamps stay real, so the verifier still sees a forward clock.
static const unsigned long BENCH_INTERVAL_MS = 0;

// ---- state ---------------------------------------------------------------
static Preferences prefs;
static mbedtls_ecdsa_context keyCtx;
static uint32_t seqNo = 0;
static uint32_t minuteNo = 0;
static char prevHash[65] = "GENESIS";
static int64_t lastTimestampMs = 0;
static int64_t syncedEpochMs = 0;      // NTP epoch at last sync
static unsigned long syncedAtMillis = 0;
static unsigned long lastBenchSignMs = 0;
static int64_t lastSignedEpochMinute = -1;
static std::vector<String> outbox;     // signed JSON awaiting delivery, in order
static const size_t OUTBOX_CAP = 120;  // two hours of minutes in RAM

static int rngCallback(void *, unsigned char *out, size_t len) {
  esp_fill_random(out, len);
  return 0;
}

static void toHex(const unsigned char *in, size_t len, char *out) {
  static const char *digits = "0123456789abcdef";
  for (size_t i = 0; i < len; i++) {
    out[2 * i] = digits[in[i] >> 4];
    out[2 * i + 1] = digits[in[i] & 0x0f];
  }
  out[2 * len] = '\0';
}

// ---- key handling --------------------------------------------------------
// Public key as SPKI base64 plus SHA-256 fingerprint, printed once at boot
// for pinning in the verifier. Compare the fingerprint out of band.
static void printPublicKey() {
  unsigned char point[65];
  size_t pointLen = 0;
  if (mbedtls_ecp_point_write_binary(&keyCtx.grp, &keyCtx.Q,
        MBEDTLS_ECP_PF_UNCOMPRESSED, &pointLen, point, sizeof(point)) != 0) {
    Serial.println("public key export failed");
    return;
  }
  // Fixed SPKI prefix for an EC P-256 public key, then the uncompressed point.
  static const unsigned char spkiPrefix[] = {
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02,
    0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03,
    0x42, 0x00};
  unsigned char spki[sizeof(spkiPrefix) + 65];
  memcpy(spki, spkiPrefix, sizeof(spkiPrefix));
  memcpy(spki + sizeof(spkiPrefix), point, pointLen);
  size_t spkiLen = sizeof(spkiPrefix) + pointLen;
  unsigned char b64[160];
  size_t b64Len = 0;
  mbedtls_base64_encode(b64, sizeof(b64), &b64Len, spki, spkiLen);
  b64[b64Len] = '\0';
  unsigned char digest[32];
  mbedtls_sha256(spki, spkiLen, digest, 0);
  char fingerprint[65];
  toHex(digest, 32, fingerprint);
  Serial.printf("device %s algorithm ecdsa-p256\n", DEVICE_ID);
  Serial.printf("publicKeySpkiBase64 %s\n", (const char *)b64);
  Serial.printf("fingerprintSha256 %s\n", fingerprint);
}

static bool loadOrCreateKey() {
  mbedtls_ecdsa_init(&keyCtx);
  if (mbedtls_ecp_group_load(&keyCtx.grp, MBEDTLS_ECP_DP_SECP256R1) != 0) return false;
  unsigned char priv[32];
  size_t stored = prefs.getBytesLength("priv");
  if (stored == sizeof(priv) && prefs.getBytes("priv", priv, sizeof(priv)) == sizeof(priv)) {
    if (mbedtls_mpi_read_binary(&keyCtx.d, priv, sizeof(priv)) != 0) return false;
    // Recompute the public point Q = d * G.
    return mbedtls_ecp_mul(&keyCtx.grp, &keyCtx.Q, &keyCtx.d, &keyCtx.grp.G,
                           rngCallback, nullptr) == 0;
  }
  if (mbedtls_ecdsa_genkey(&keyCtx, MBEDTLS_ECP_DP_SECP256R1,
                           rngCallback, nullptr) != 0) return false;
  if (mbedtls_mpi_write_binary(&keyCtx.d, priv, sizeof(priv)) != 0) return false;
  prefs.putBytes("priv", priv, sizeof(priv));
  Serial.println("generated a new device key; pin the public key below");
  return true;
}

static void loadChainState() {
  seqNo = prefs.getUInt("seq", 0);
  minuteNo = prefs.getUInt("minute", 0);
  String head = prefs.getString("prevHash", "GENESIS");
  strncpy(prevHash, head.c_str(), sizeof(prevHash) - 1);
  prevHash[sizeof(prevHash) - 1] = '\0';
  lastTimestampMs = (int64_t)prefs.getULong64("lastTs", 0);
}

static void saveChainState() {
  prefs.putUInt("seq", seqNo);
  prefs.putUInt("minute", minuteNo);
  prefs.putString("prevHash", prevHash);
  prefs.putULong64("lastTs", (uint64_t)lastTimestampMs);
}

// ---- clock ---------------------------------------------------------------
// NTP once wifi is up, then extrapolated from millis so a wifi drop does not
// stop the clock. A re-sync that would move time backwards is ignored, and
// signing refuses any timestamp at or before the last signed one. The
// verifier refuses rollback too; this guard keeps the device from wasting
// sequence numbers on readings that can never verify.
static void syncClock() {
  time_t now = time(nullptr);
  if (now < 1700000000) return;  // NTP has not answered yet
  int64_t epochMs = (int64_t)now * 1000;
  if (epochMs <= lastTimestampMs) return;
  syncedEpochMs = epochMs;
  syncedAtMillis = millis();
}
static int64_t nowMs() {
  if (syncedEpochMs == 0) return 0;
  return syncedEpochMs + (int64_t)(millis() - syncedAtMillis);
}

// ---- sensing -------------------------------------------------------------
struct Sample {
  float generatorAmps;
  float flatAmps[FLAT_COUNT];
  int vibrationPulses;
};

// RMS current per channel over the sample window. The CT output is biased
// near mid rail by its divider; removing the mean removes that bias, so no
// fixed offset constant is needed. ESP32 ADC readings are approximate and
// nonlinear near the rails: calibrate against a clamp meter at real loads.
static Sample sampleSensors() {
  const int channels = 1 + FLAT_COUNT;
  int pins[1 + FLAT_COUNT];
  pins[0] = GENERATOR_CT_PIN;
  for (int i = 0; i < FLAT_COUNT; i++) pins[1 + i] = FLAT_CT_PINS[i];
  double sum[1 + FLAT_COUNT] = {0};
  double sumSq[1 + FLAT_COUNT] = {0};
  long count = 0;
  int vibrationPulses = 0;
  int lastVibration = digitalRead(VIBRATION_PIN);
  unsigned long start = millis();
  while (millis() - start < SAMPLE_WINDOW_MS) {
    for (int c = 0; c < channels; c++) {
      double mv = analogReadMilliVolts(pins[c]);
      sum[c] += mv;
      sumSq[c] += mv * mv;
    }
    count++;
    int v = digitalRead(VIBRATION_PIN);
    if (v != lastVibration) {
      vibrationPulses++;
      lastVibration = v;
    }
  }
  Sample s;
  float amps[1 + FLAT_COUNT];
  for (int c = 0; c < channels; c++) {
    double mean = sum[c] / count;
    double variance = sumSq[c] / count - mean * mean;
    if (variance < 0) variance = 0;
    double rmsVolts = sqrt(variance) / 1000.0;
    amps[c] = (float)(rmsVolts * AMPS_PER_VOLT);
  }
  s.generatorAmps = amps[0];
  for (int i = 0; i < FLAT_COUNT; i++) s.flatAmps[i] = amps[1 + i];
  s.vibrationPulses = vibrationPulses;
  return s;
}

static int loadBandFor(float amps) {
  if (amps < 2.0f) return 1;
  if (amps < 6.0f) return 2;
  return 3;
}

// ---- signing one minute --------------------------------------------------
static bool signMinute() {
  int64_t ts = nowMs();
  if (ts == 0) {
    Serial.println("clock not synced yet, holding this minute unsigned");
    return false;
  }
  if (ts <= lastTimestampMs) {
    Serial.println("clock at or behind last signed minute, refusing to sign");
    return false;
  }
  Sample s = sampleSensors();
  // Re-read the clock after the sample window so the timestamp is the
  // signing time, and check rollback again before spending a sequence number.
  ts = nowMs();
  if (ts <= lastTimestampMs) {
    Serial.println("clock rolled back during sampling, refusing to sign");
    return false;
  }

  bool flatOn[FLAT_COUNT];
  int flatBand[FLAT_COUNT];
  float flatAmpsTotal = 0;
  for (int i = 0; i < FLAT_COUNT; i++) {
    if (FLAT_CT_FITTED[i]) {
      flatOn[i] = s.flatAmps[i] >= FLAT_ON_AMPS;
      flatBand[i] = loadBandFor(s.flatAmps[i]);
      flatAmpsTotal += s.flatAmps[i];
    } else {
      flatOn[i] = digitalRead(FLAT_INPUT_PINS[i]) == LOW;
      flatBand[i] = FLAT_DEFAULT_BAND[i];
    }
  }
  bool generatorOn = s.generatorAmps >= GENERATOR_ON_AMPS || s.vibrationPulses > 20;
  // Fuel estimate from measured current and assumed voltage. Idle burn is
  // the floor while running; a stopped generator burns nothing.
  float litres = 0;
  if (generatorOn) {
    float amps = s.generatorAmps > flatAmpsTotal ? s.generatorAmps : flatAmpsTotal;
    float kw = amps * ASSUMED_VOLTAGE * ASSUMED_POWER_FACTOR / 1000.0f;
    float litresPerHour = FUEL_IDLE_LITRES_PER_HOUR + kw * FUEL_LITRES_PER_KWH;
    litres = litresPerHour / 60.0f;
  }
  // Quantise to integer milli litres and format from the integer. C printf
  // rounds %.3f half to even while JavaScript toFixed rounds half up, so
  // formatting the float directly could make the signed payload differ from
  // the payload the verifier rebuilds. Integer formatting cannot drift.
  long litresMilli = lroundf(litres * 1000.0f);
  char litresField[24];
  snprintf(litresField, sizeof(litresField), "%ld.%03ld",
           litresMilli / 1000, litresMilli % 1000);
  // Vibration switch pulses in the sample window, scaled to a milli g style
  // proxy number. It is a pulse count, not an accelerometer reading, and the
  // signed field only claims what the switch saw.
  int vibrationMilli = s.vibrationPulses * 10;

  char flatsField[64] = "";
  for (int i = 0; i < FLAT_COUNT; i++) {
    char part[16];
    snprintf(part, sizeof(part), "%s%s:%d", i ? "," : "", FLAT_IDS[i],
             flatOn[i] ? flatBand[i] : 0);
    strncat(flatsField, part, sizeof(flatsField) - strlen(flatsField) - 1);
  }

  uint32_t nextSeq = seqNo + 1;
  uint32_t nextMinute = minuteNo + 1;
  char payload[512];
  snprintf(payload, sizeof(payload), "CLM1|%s|%s|%u|%u|%lld|%d|%s|%s|%d|-1|%s",
           COMPOUND_ID, DEVICE_ID, nextSeq, nextMinute, (long long)ts,
           generatorOn ? 1 : 0, litresField, flatsField, vibrationMilli, prevHash);

  unsigned char digest[32];
  mbedtls_sha256((const unsigned char *)payload, strlen(payload), digest, 0);
  char hashHex[65];
  toHex(digest, 32, hashHex);

  mbedtls_mpi r, sigS;
  mbedtls_mpi_init(&r);
  mbedtls_mpi_init(&sigS);
  int rc = mbedtls_ecdsa_sign(&keyCtx.grp, &r, &sigS, &keyCtx.d,
                              digest, sizeof(digest), rngCallback, nullptr);
  if (rc != 0) {
    Serial.printf("signing failed, mbedtls error %d\n", rc);
    mbedtls_mpi_free(&r);
    mbedtls_mpi_free(&sigS);
    return false;
  }
  unsigned char sigRaw[64];
  mbedtls_mpi_write_binary(&r, sigRaw, 32);
  mbedtls_mpi_write_binary(&sigS, sigRaw + 32, 32);
  mbedtls_mpi_free(&r);
  mbedtls_mpi_free(&sigS);
  char sigHex[129];
  toHex(sigRaw, 64, sigHex);

  char flatsJson[256] = "";
  for (int i = 0; i < FLAT_COUNT; i++) {
    char part[80];
    snprintf(part, sizeof(part), "%s{\"id\":\"%s\",\"on\":%s,\"loadBand\":%d}",
             i ? "," : "", FLAT_IDS[i], flatOn[i] ? "true" : "false", flatBand[i]);
    strncat(flatsJson, part, sizeof(flatsJson) - strlen(flatsJson) - 1);
  }
  char json[1024];
  snprintf(json, sizeof(json),
    "{\"version\":\"CLM1\",\"compoundId\":\"%s\",\"deviceId\":\"%s\","
    "\"algorithm\":\"ecdsa-p256\",\"seq\":%u,\"minute\":%u,\"timestampMs\":%lld,"
    "\"generatorOn\":%s,\"litresUsed\":%s,\"flats\":[%s],"
    "\"vibrationMilli\":%d,\"lux\":-1,\"prevHash\":\"%s\","
    "\"hash\":\"%s\",\"signature\":\"%s\"}",
    COMPOUND_ID, DEVICE_ID, nextSeq, nextMinute, (long long)ts,
    generatorOn ? "true" : "false", litresField, flatsJson, vibrationMilli,
    prevHash, hashHex, sigHex);

  // Persist chain state before delivery. A reboot after this point can lose
  // the reading but can never reuse its sequence number; the verifier will
  // see a gap and refuse later minutes until the missing one is recovered.
  // That is deliberate: a visible gap beats a silent replay.
  seqNo = nextSeq;
  minuteNo = nextMinute;
  strncpy(prevHash, hashHex, sizeof(prevHash) - 1);
  lastTimestampMs = ts;
  saveChainState();

  Serial.println(json);
  if (outbox.size() < OUTBOX_CAP) {
    outbox.push_back(String(json));
  } else {
    Serial.println("outbox full, reading kept on serial only");
  }
  return true;
}

// Deliver queued readings oldest first. The verifier accepts minutes only
// in sequence, so the outbox must never reorder or skip.
static void flushOutbox() {
  if (POST_URL[0] == '\0' || WiFi.status() != WL_CONNECTED) return;
  while (!outbox.empty()) {
    HTTPClient http;
    http.begin(POST_URL);
    http.addHeader("Content-Type", "application/json");
    int code = http.POST(outbox.front());
    http.end();
    if (code < 200 || code >= 300) {
      Serial.printf("post failed with %d, keeping %u readings queued\n",
                    code, (unsigned)outbox.size());
      return;
    }
    outbox.erase(outbox.begin());
  }
}

// ---- Arduino entry points --------------------------------------------------
void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);
  pinMode(VIBRATION_PIN, INPUT);
  for (int i = 0; i < FLAT_COUNT; i++) pinMode(FLAT_INPUT_PINS[i], INPUT_PULLUP);

  prefs.begin("clmeter", false);
  loadChainState();
  if (!loadOrCreateKey()) {
    Serial.println("key setup failed, halting");
    while (true) delay(1000);
  }
  printPublicKey();
  Serial.printf("resuming at seq %u minute %u head %s\n", seqNo, minuteNo, prevHash);

  if (WIFI_SSID[0] != '\0') {
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    configTime(3600, 0, "pool.ntp.org", "time.google.com");  // WAT, UTC+1, no DST
  } else {
    Serial.println("no wifi configured: clock cannot sync, readings will hold");
  }
}

void loop() {
  if (WiFi.status() == WL_CONNECTED) syncClock();
  flushOutbox();

  int64_t ts = nowMs();
  bool due = false;
  if (BENCH_INTERVAL_MS > 0) {
    due = ts > 0 && millis() - lastBenchSignMs >= BENCH_INTERVAL_MS;
    if (due) lastBenchSignMs = millis();
  } else if (ts > 0) {
    int64_t epochMinute = ts / 60000;
    // Sign in the first two seconds of each new minute, once.
    due = epochMinute != lastSignedEpochMinute && (ts % 60000) < 2000;
    if (due) lastSignedEpochMinute = epochMinute;
  }
  if (due) {
    signMinute();
    flushOutbox();
  }
  delay(50);
}
