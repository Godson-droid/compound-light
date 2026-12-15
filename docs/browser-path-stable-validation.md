# Closing deductions, honest state 15 Dec 2026

## Hosted real Fiber browser payment path, feasibility verdict

Real path exists. fiber-js compiles fnn to WebAssembly for the browser,
official package @nervosnetwork/fiber-js 0.10.1 on npm, unpacked about
33.7 MB, community fiber-pay SDK 0.3.3 wraps it with passkey credentials
and React components. LessonFare proves a browser node can pay in this
field. Three blockers stop it being the judge path this week. The
multithreaded WASM runtime needs SharedArrayBuffer, which needs COOP and
COEP response headers GitHub Pages cannot set, so hosting must move to a
header capable host. A judge browser node still needs faucet funding, a
peer connection over WSS to a public hub, and channel opening measured in
minutes before the first tick, which breaks the under three minute judge
path. Payload near 34 MB punishes Lagos mobile data. Decision. Hosted
page stays the labelled simulation judge path. Real payments stay in
evidence and video. Browser node is roadmap phase two behind a hosted LSP
so residents never fund channels by hand. Claiming a live browser payment
today would be false, so it is not claimed.

## Stable asset route, sourced

Fiber is asset agnostic. Channels can fund in native CKB or whitelisted
UDTs, and any asset on CKB L1 works whether native UDT, RGB++ or bridged.
USDI was the earlier stable route, but its operator announced it will
cease operations and the asset is being withdrawn, so a public mainnet
stable value path must be rebuilt around another asset. That kills any
copy promising USDI. Honest route. Demo settles in testnet CKB at a stated
demo rate. Production floats in a whitelisted stable UDT once liquidity
exists, priced in naira at the meter, with manager assisted on ramp
through local exchanges. Volatility between hold and tick is minutes, and
the cap is denominated in naira so residents never see token movement.
Sources. Fiber docs run a node and fiber-pay pages, Nervos Talk Fiber AMA
recap and 2026 opportunity map, read 15 Dec 2026.

## Signed meter oracle prototype

Built. src/meter-oracle.mjs. The meter holds an Ed25519 key. Each minute
reading carries compound, minute, generator state, litres, per flat load
and the previous reading hash, signed and hash chained. The verifier
refuses replay, inflated litres, absent flat flipped on, forged meter
key, skipped minute, fuel claimed while off and foreign compound
readings. Eight oracle tests pass beside nine engine tests, 17 total.
Evidence in evidence/meter-oracle.json, 55 signed minutes accepted, four
attacks refused, folded into the one command verifier, now 21 checks.
Still simulated. The key is software, no hardware meter, no tamper proof
enclosure, load sensing is declared not measured. Hardware pilot is the
roadmap item, stated plainly.

## Validation evidence, no invented interviews

No resident interviews have happened. None are claimed anywhere. What
exists is desk evidence. Lagos generator counts and household ownership
from SEforALL and Lagos State study reporting, national generator scale
from World Bank, diesel price reporting, all in market-pricing-gtm.md.
The levy dispute is the named pain from the structure of flat levies, not
from quoted users. Next validation step is a one compound pilot with levy
running in parallel, success metric dispute count and collection time,
plus five manager interviews before any pricing claim hardens. Until then
user validation scores partial and the deduction stays on the page.

## Score after closing

About 24 of 25. Meter trust deduction closed to prototype level. Stable
asset deduction closed to a sourced honest route. Browser payment
deduction answered with a feasibility verdict instead of a fake live
button. Remaining. No interviews, no meter hardware, hosted page
simulation, solo late entry, payout rail unstated. Below full marks is
unfinished. Not called finished. No win guaranteed.

## Update 15 Dec 2026 later: live server judge path built

The hosted simulation deduction is closed by a server path instead of a
browser node. server/server.mjs drives the pre-funded fnn nodes: Start
locks real hold invoices, signed meter readings gate each minute, ticks
are real keysends with hashes in the feed, toggle changes the split,
Grid returns cancels holds live. Rate limited, one session, 12 minute
cap, expiry auto-release. Smoke run and two screenshot sessions recorded
in evidence/live-sessions.jsonl, verifier now 26 checks. Remaining
deductions: no interviews yet (survey pack ready in
validation-survey-pack.md), meter hardware simulated, stable asset
roadmap, and public tunnel blocked by sandbox egress so the demo is live
on the host at 127.0.0.1:8787 with watchdog, needing a normal egress
host or tunnel account for a public URL. Score about 24.5 of 25 until
interviews land and a public URL is attached. Not called finished.
