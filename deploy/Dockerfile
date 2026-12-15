FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 curl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ARG FNN_VERSION=v0.10.1
RUN curl -fsSL -o /tmp/fnn.tar.gz \
      https://github.com/nervosnetwork/fiber/releases/download/${FNN_VERSION}/fnn_${FNN_VERSION}-x86_64-linux-portable.tar.gz \
 && mkdir -p fnn && tar -xzf /tmp/fnn.tar.gz -C fnn \
 && chmod +x fnn/fnn fnn/fnn-cli && rm /tmp/fnn.tar.gz && ./fnn/fnn --version
COPY package.json ./
COPY server ./server
COPY src ./src
COPY web/index.html ./web/index.html
COPY scripts/ckbkey.py scripts/fiberrpc.py ./scripts/
COPY deploy/bootstrap.py deploy/entrypoint.sh ./deploy/
RUN chmod +x deploy/entrypoint.sh && mkdir -p run evidence nodes \
 && useradd -m app && chown -R app:app /app
USER app
ENV PORT=7860
EXPOSE 7860
CMD ["bash", "deploy/entrypoint.sh"]
