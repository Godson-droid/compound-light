# Slim two-node image for 512 MB hosts (Render free): hub + residents fnn
# nodes, Node heap capped, gossip/graph sync off (see deploy/bootstrap.py).
FROM debian:bookworm-slim AS fnn
ARG FNN_VERSION=v0.10.1
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
 && curl -fsSL -o /tmp/fnn.tar.gz \
      https://github.com/nervosnetwork/fiber/releases/download/${FNN_VERSION}/fnn_${FNN_VERSION}-x86_64-linux-portable.tar.gz \
 && mkdir -p /fnn && tar -xzf /tmp/fnn.tar.gz -C /fnn \
 && chmod +x /fnn/fnn && rm -f /fnn/fnn-cli
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=fnn /fnn ./fnn
RUN ./fnn/fnn --version
COPY package.json ./
COPY server ./server
COPY src ./src
COPY web/index.html web/survey.html web/meter.html ./web/
COPY scripts/ckbkey.py scripts/fiberrpc.py scripts/measure-memory.py ./scripts/
COPY deploy/bootstrap.py deploy/entrypoint.sh ./deploy/
RUN chmod +x deploy/entrypoint.sh && mkdir -p run evidence nodes \
 && useradd -m app && chown -R app:app /app
USER app
ENV PORT=7860 HOST=0.0.0.0 NODE_OPTIONS=--max-old-space-size=32 MALLOC_ARENA_MAX=2 TOKIO_WORKER_THREADS=2
EXPOSE 7860
CMD ["bash", "deploy/entrypoint.sh"]
