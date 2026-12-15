# Stable UDT tick, honest state 15 Dec 2026

## Verdict

A stablecoin tick is done. The Stable++ testnet faucet at
testnet0815.stablepp.xyz/faucet claims a fixed 20 RUSD. That claim was made
to flat-a, a 15 RUSD Fiber channel was opened flat-a to hub, three 0.187
RUSD keysend minute ticks settled Success with fee 0, and a cooperative
close reconciled to exactly the 20 RUSD claimed. The earlier cWBTC run
below stays as the mechanics proof that came first. Full hashes and raw
responses are in evidence/stable-udt.json.

## What the config says

fnn v0.10.1. The testnet template at fnn/config/testnet/config.yml and every
node config under nodes/ whitelist exactly one UDT, RUSD, code hash
0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a, args
0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b, auto
accept amount 1000000000 raw, which is 10 RUSD at 8 decimals. Both the hub
and flat-a reported the same single entry from node_info udt_cfg_infos.
USDI appears only in the mainnet template, auto accept amount 10000000, so
there is no USDI testnet route in this config.

## RUSD attempt on the existing nodes

No local node was running at the start and ports 8115, 8227, 8237, 8247,
8257 and 8787 were free. The existing hub and flat-a residents node were
started with run/start-nodes.sh. The Render demo was not touched. On chain
checks through the testnet indexer showed hub holding 9699.99999262 CKB and
each flat holding 7999.99999536 CKB, with zero RUSD cells and zero RUSD raw
on all four addresses.

flat-a then called open_channel to the hub for 1000000000 raw RUSD with the
RUSD funding type script. Negotiation started and returned temporary
channel id 0x2c589abd5dd6d4531f91f2680ed91c9a6afb0cb2f69d6932d48b219b7a83d387.
The hub auto accepted at the 10 RUSD threshold. Funding then failed with
this exact log line from flat-a.

Failed to fund channel (attempt 1/5): Insufficient cells available for
funding: other error: can not find enough UDT owner cells for funding
transaction

The pending channel then disappeared from list_channels. The three
preexisting CKB channels stayed ChannelReady with unchanged balances. No
RUSD tick was sent and none is claimed.

## How RUSD was acquired

The first pass missed the Stable++ testnet deployment. Its faucet page
offers Claim 20 RUSD and performs the transfer client side. The claim was
replicated exactly as the faucet page does it: fixed 20 RUSD to flat-a,
change back to the faucet, claim transaction
0xd1a9f981085a291f463f6a694368498c96c61a60c115ba9e2703538e6f5bddf5
committed in block 0x165039d. Faucet signing material was fetched in
memory from the public faucet bundle at runtime, never stored or printed,
and used for no other amount or recipient. The FiberNuts ecash route and
self issuing an xUDT were both rejected earlier for the reasons recorded
in the evidence file.

## UDT tick proof with cWBTC

Two throwaway nodes were created outside the existing node directories, at
/tmp/cl-udt/udt-flat and /tmp/cl-udt/udt-hub, so existing stores and
configs were never edited. The cWBTC whitelist entry from the official
Fiber guide was added to those two configs only. Each node claimed 10000
testnet CKB from the CKB faucet. udt-flat claimed 100 cWBTC from the cWBTC
faucet, claim uDb9FEa-iRUuLRJMsn, transaction
0x09cea732f0fc73c903cab23828b953a449bc462e4c190cf00276fe8eb903a052,
confirmed on chain.

udt-flat opened a private channel to udt-hub funded with 2000000000 raw
cWBTC, which is 20 cWBTC. Channel id
0x590f2240f6919ab4f21d36b83d041f4c5dc275760f336a1ca078773f949d4350 reached
ChannelReady. Funding transaction
0x60aba50b8abd161d231f9a32a74d3cdf8ce36624f413c45c0ff3ee040e6add90 committed
in block 0x16502b4, output 0 holding 370 CKB capacity, the 185 CKB reserve
per side, carrying the 20 cWBTC. On chain cWBTC at udt-flat fell from
10000000000 raw to 8000000000 raw change, exactly the funded amount.

Three keysend minute ticks of 1000000 raw each, 0.01 cWBTC per tick, were
sent flat to hub with the cWBTC type script. All three settled Success
with fee 0.

Tick 1 payment hash
0x12419b061c50cda1b1d01b4e4c2931de32b94d431798bbda85b6955ce4f00d8b.
Tick 2 payment hash
0xd5f03aa8d44bd679248fe2ea25d48050ea428e309137c94ac6d81c27f9d00342.
Tick 3 payment hash
0x2c6e320763d7f0809e0ca029f82d6740f020c735f24993d6477158e29bc38625.

Channel balances after the ticks read flat 1997000000 raw and hub 3000000
raw from both sides. The channel was then closed cooperatively with force
false. Shutdown transaction
0x0f3956bc37ead794b7040adadd08789fe1dce5d8a7b067f8067bed128b190648 committed
in block 0x16502c1, paying hub 3000000 raw and flat 1997000000 raw. Final
on chain cWBTC reads flat 9997000000 raw and hub 3000000 raw, totalling
10000000000 raw, exactly the faucet amount. Nothing was created or lost.

## Stable tick, done

flat-a opened a private 15 RUSD channel to the hub, channel id
0x0d8c2e6991351a5dae659dfb3092e989c7d2a7675335a0438e6ea0931c165b3a,
funding transaction
0x4b50ced64a618cbeac687d48508d5e04c22b3a29909bf71a7627e559c713e5d2
committed in block 0x16503a5, ChannelReady with flat-a local 15 RUSD and
hub remote 15 RUSD. Three keysend minute ticks of 0.187 RUSD each settled
Success with fee 0, payment hashes
0x115e97e37dd86b0065bd1098d1b7673ea21b770d61ba1904bedccd3ab742f3d3,
0xf7a5411525e4aa1732dd205e5d97d7a1dd7270e6dc089d1bceb88b7f89130063 and
0x164b5b77263625c63231cd640f1bce520397d95e9aa98b80b13fc6b8f0050251.
Cooperative close, shutdown transaction
0xcd213ff53f7a489a173b157124b72ceee42e312b0b8f70cd3357af0bfd776c5a
committed in block 0x16503ad. Final on chain RUSD: flat-a 19.439 RUSD,
hub 0.561 RUSD, total exactly the 20 RUSD claimed. Demo page ticks still
settle in testnet CKB at a stated rate; the stable asset path is now
proven end to end on testnet, and production still needs mainnet stable
liquidity and a local on ramp.

## Cleanup

Throwaway cWBTC node data remains in /tmp/cl-udt. The RUSD claim, channel
and ticks ran on the existing hub and flat-a nodes. Nothing was submitted
to CKBoost in this pass.
