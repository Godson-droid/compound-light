# Compound Light public deploy (free, no card)

Bundle proven 15 Dec 2026: clean-directory bootstrap created 4 fresh fnn
nodes, claimed faucet, opened 3 channels (1900 CKB local each flat), and a
full judge session passed (holds Received, 10 real keysend ticks, toggle
C on / B off, grid return cancelled all holds, hub +9.35 CKB).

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
No card for free tier. 512 MB RAM (tight for 4 fnn nodes), spins down
after 15 min idle, cold start plus bootstrap on wake.
New Web Service, Docker runtime, root directory with deploy/Dockerfile
copied to ./Dockerfile. Render sets PORT; entrypoint honours it.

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
