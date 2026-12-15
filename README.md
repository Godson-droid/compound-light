# Compound Light

Pay only for the generator minutes you use.

Lagos compounds share one big generator because it is cheaper per unit than every flat
running a small one. The flat monthly fuel levy still charges the resident who travelled
all month the same as the flat running two air conditioners every night. Compound Light
replaces the levy with metered shared cost on the Fiber Network:

- Each flat locks a **capped Fiber hold invoice** for tonight's generator window. The
  manager cannot settle it: the preimage stays with the meter service.
- Every generator minute, a **keysend tick** splits that minute's fuel cost among flats
  switched on, weighted by agreed load band. Absent flats pay zero.
- Cap hit cuts that flat's feed off automatically. No debt spiral.
- **Grid returns**: billing stops at once and every unused hold is cancelled back to the
  flat. No custody, no cash collection, no dispute over hours run.
- The manager sees fuel fund, litres, run hours and per flat usage live.

## Proof on CKB testnet (Pudge)

Real fnn v0.10.1 nodes, faucet funded, three channels flat to compound hub:

- Spike (`evidence/spike.json`): hold invoice paid and held, wrong preimage settle
  refused (Hash mismatch), correct preimage settle Paid, double settle refused
  (Invoice is already paid), second hold cancelled with payment Failed and funds
  returned, keysend tick Success.
- Evidence night (`evidence/evidence.json`): 55 generator minutes, **109 keysend ticks
  across 3 flats totalling 101.75 CKB**, every tick Success with payment hash recorded.
  Flat B absent first 10 minutes paid exactly 0. Flat C hit its ₦900 cap at minute 9 and
  was cut off; its hold settled for arrears. Grid return released Flat A (80 CKB) and
  Flat B (40 CKB) holds unused. Manager settle attacks, replay tick and double settle
  all refused. Channel balances reconcile to the shannon: hub gained exactly ticks plus
  the settled hold, nothing more.

Demo scale: 1 testnet CKB is shown as ₦100. Minute fuel cost ₦187 (about 8 litres per
hour diesel at ₦1,400 per litre for a compound generator).


## Live judge path, real payments from your clicks

`bash run/start-all.sh` brings up the CKB relay, the slim two-node live
stack (compound hub plus one residents node carrying three flat accounts,
each with its own cap hold and tick accounting on one pre-funded channel),
and the API server on http://127.0.0.1:8787. Two nodes fit free 512 MB
hosts: fresh cold-start bootstrap plus a full judge session peaked at
103.9 MiB PSS measured 15 Dec 2026 (hub, residents and server; gossip and
network graph sync off, Node heap capped at 32 MB). The evidence night
above used separate flat nodes and three channels; the live page trades
per-flat node custody for hostability, and production residents would
hold their own wallet or LSP account per flat.
Open the page and press Start generator: the server locks real capped
hold invoices for three flats (20, 12 and 15 testnet CKB), a signed
meter oracle gates every minute, ticks settle as real keysend payments
with hashes in the feed, toggling a flat changes the split next minute,
and Grid returns cancels every hold so unused caps go back. One session
at a time, 12 minutes maximum, rate limited per address, 60 sessions a
day, expiry auto-releases holds. Disposable testnet funds only.
`node scripts/live-smoke.mjs` runs the whole path headless and asserts
hashes, toggle behaviour and hold release. Every finished session is
appended to `evidence/live-sessions.jsonl` and recomputed by the
verifier. Public tunnel from this sandbox is blocked by egress rules
(cloudflared, localtunnel, tunnelmole and SSH tunnels tested); drop a
tunnel command in `run/tunnel.sh` on any host with normal egress.

## Real versus simulated

| Part | Status |
| --- | --- |
| Fiber channels, hold settle, hold cancel, keysend ticks | Real, CKB testnet |
| Attacks: manager custody, wrong preimage, double settle, replay | Real, refused |
| Generator meter and load sensing | Simulated, labelled. Signed meter readings are the prototype oracle |
| Naira pricing | Demo scale. Production needs a stable asset and local on ramp |
| Web page | Live judge path: real holds, ticks and release on the two-node stack |

## Run it

```bash
npm test                            # engine, meter oracle and server tests
node scripts/verify.mjs             # evidence checks, one command
python3 scripts/measure-memory.py   # live stack PSS against 512 MB
# web demo: open web/index.html, or serve the folder
python3 -m http.server -d web 8080
```

Reproduce the Fiber evidence (needs fnn v0.10.1 release binary in `fnn/`, see
`scripts/`): setup nodes, faucet claim, start four nodes, open channels sequentially,
run `scripts/spike.py`, then `node scripts/evidence.mjs`. In sandboxes where direct
egress is intercepted, `scripts/ckb-relay.py` relays CKB RPC through the proxy.

## Market

Lagos has about 4.5 million generators, 72 percent of households own at least one,
the grid meets about a fifth of demand, and residents spend an estimated 14 trillion
naira a year on generator fuel (SEforALL and Lagos State study). Diesel about 1,800
naira a litre in October 2026. Full sources, pricing and go to market in
docs/market-pricing-gtm.md. Quest copy in docs/quest-copy.md, video script in
docs/video-script.md, rival resweep in docs/rival-resweep.md.

## Business

Facility managers and estate associations pay per compound monthly plus 1 percent of the
fuel fund routed. Acquisition through the people who already collect the levy: facility
managers, estate associations, generator service firms, inverter installers.

MIT licence. Built for the Fiber Network Product Hackathon.


Signed meter oracle prototype in src/meter-oracle.mjs, evidence in evidence/meter-oracle.json. Browser payment path, stable asset route and validation honesty in docs/browser-path-stable-validation.md. Verify everything with node scripts/verify.mjs, 21 checks. Tests with npm test, 17 passing.
