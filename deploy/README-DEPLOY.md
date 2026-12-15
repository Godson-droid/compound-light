# Compound Light public deploy (free, no card)

Slim two-node bundle proven 15 Dec 2026: clean-directory bootstrap created
2 fresh fnn nodes (hub plus residents carrying three flat accounts),
claimed faucet for both, opened one 2000 CKB channel (1900 CKB local on
residents), and a full judge session passed (3 distinct holds Received,
10 real keysend ticks, toggle C on / B off with B uncharged while off,
grid return cancelled all holds, hub gain = residents loss = ticks
9.35 CKB). Peak memory during that fresh session: 103.9 MiB PSS total
(hub, residents, Node server), well inside Render free 512 MB. Slimming:
network graph sync and node announce off, no bootnodes, gossip maintenance
hourly, watchtower check hourly (built-in watchtower cannot be disabled
without a standalone watchtower, fnn refuses to start), Node heap capped
32 MB, malloc arenas and tokio workers capped, multi-stage image without
fnn-cli or curl in the runtime layer. Earlier four-node bundle also proved
3 channels from separate flat nodes; that remains the evidence-night
topology, the live page uses two nodes for hostability.

## Option A: Hugging Face Docker Space (recommended)
Free CPU basic, no card, 16 GB RAM, sleeps after long inactivity and wakes
on visit (bootstrap reruns, about 5 to 10 minutes to channels ready).
1. Sign in at huggingface.co (Google or email), New Space, name
   compound-light, SDK: Docker, blank template, CPU basic free.
2. Upload the compound-light folder contents (Dockerfile must be at Space
   root: copy deploy/Dockerfile to ./Dockerfile, keep deploy/ as is).
   Exclude nodes/, fnn/, run/, ckboost/, evidence/, web/shots/.
3. Space README.md frontmatter:
   ---
   title: Compound Light
   sdk: docker
   app_port: 7860
   ---
4. Optional Space secrets: FIBER_SECRET_KEY_PASSWORD (any disposable
   string), CKB_RPC_URL (default https://testnet.ckbapp.dev/).
5. Public URL: https://<user>-compound-light.hf.space
   Verify: /api/health ok true, then run a session on the page.

## Option B: Render free web service
No card for free tier. 512 MB RAM: two-node stack peaked at 103.9 MiB PSS
in the fresh bootstrap test, so memory fits with wide margin. Spins down
after 15 min idle, cold start plus bootstrap (faucet plus one channel,
about 5 to 10 minutes) on wake.
New Web Service, Docker runtime, root directory with the repo-root
Dockerfile. Render sets PORT; the server binds 0.0.0.0:$PORT
immediately at container start (before any bootstrap work) so the
Render port scan passes in seconds. Faucet claims, fnn startup and
channel opening then run in the background (deploy/bootstrap.py run),
logging timestamped stage lines to stdout for the Render log stream.
GET /api/health answers 200 from the first second with
{ok:true, ready:false, bootstrap:{stage, detail, elapsed_s}} through
stages starting, setup, faucet, nodes, channel, then ready:true once
the channel is ChannelReady. POST /api/session returns 503 with the
bootstrap stage until ready. Every network step has a timeout and
retries with backoff (FAUCET_ATTEMPTS, FAUCET_TIMEOUT_S,
NODE_RPC_TIMEOUT_S, CHANNEL_DEADLINE_S env knobs); a dead fnn node is
restarted by the bootstrap supervisor, and the entrypoint restarts
bootstrap itself if it ever exits.

## Not viable free/no-card
Fly.io and Railway now require a card or paid plan for persistent apps.
Vercel serverless cannot run fnn nodes. Cloudflare quick tunnel and
localhost.run are blocked by sandbox egress; Pinggy free tunnel works
from the sandbox but expires every 60 minutes and the URL rotates
(run/tunnel.sh auto-restarts it, current URL in run/tunnel-url.txt).
Pinggy is interim only, never the submission URL.

## Persistence note
State is ephemeral on free hosts by design: every cold start recreates
disposable testnet nodes, faucet funds and channels. Nothing of value is
stored. Judging impact: first visit after sleep waits for bootstrap;
page and /api/health answer immediately, sessions work once channels
are ready (health channels ChannelReady).
