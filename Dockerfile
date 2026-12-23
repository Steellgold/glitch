# syntax=docker/dockerfile:1

FROM node:26-slim
WORKDIR /app

# System packages change rarely, so this layer stays cached across code deploys:
# Fonts for the charts of /stats, curl for Piper (Debian, not Alpine: Piper's onnxruntime aborts on musl even with gcompat):
RUN apt-get update && apt-get install -y --no-install-recommends fontconfig fonts-dejavu-core curl ca-certificates && rm -rf /var/lib/apt/lists/*

# Voices of the school bots: downloads are kept in a BuildKit cache mount and copied into the image, so a deploy never downloads them again:
RUN --mount=type=cache,id=piper,target=/tmp/piper-cache \
  mkdir -p /opt/piper /opt/voices /tmp/piper-cache/bin /tmp/piper-cache/voices \
  && if [ ! -x /tmp/piper-cache/bin/piper ]; then \
    curl -fsSL https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz | tar -xz --strip-components=1 -C /tmp/piper-cache/bin; \
  fi \
  && cp -a /tmp/piper-cache/bin/. /opt/piper/ \
  && for voice in gilles/low/fr_FR-gilles-low siwis/low/fr_FR-siwis-low siwis/medium/fr_FR-siwis-medium upmc/medium/fr_FR-upmc-medium mls/medium/fr_FR-mls-medium tom/medium/fr_FR-tom-medium; do \
    name="$(basename "$voice")"; \
    base="https://huggingface.co/rhasspy/piper-voices/resolve/main/fr/fr_FR/$voice"; \
    cache="/tmp/piper-cache/voices/$name"; \
    [ -s "$cache.onnx" ] || (curl -fsSL -o "$cache.onnx.tmp" "$base.onnx" && mv "$cache.onnx.tmp" "$cache.onnx"); \
    [ -s "$cache.onnx.json" ] || (curl -fsSL -o "$cache.onnx.json.tmp" "$base.onnx.json" && mv "$cache.onnx.json.tmp" "$cache.onnx.json"); \
    cp "$cache.onnx" "/opt/voices/$name.onnx"; \
    cp "$cache.onnx.json" "/opt/voices/$name.onnx.json"; \
  done
ENV SCHOOL_PIPER_BINARY=/opt/piper/piper SCHOOL_VOICES_DIR=/opt/voices SCHOOL_TTS_ENGINE=piper

# Install PNPM:
RUN npm install -g pnpm@11.25.0

# Install dependencies first: this layer is reused as long as the manifest and lockfile do not change:
# The hooks installer is copied before install because the root prepare script calls it (it is a no-op without .git).
COPY ./package.json ./pnpm-lock.yaml ./pnpm-workspace.yaml ./
COPY ./scripts/git-hooks/install.mjs ./scripts/git-hooks/install.mjs
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --store-dir=/pnpm/store

# Copy only the runtime files needed by the bots:
COPY ./tsconfig.json ./
COPY ./src ./src

# Bots to run in this container, comma separated (glitch, school):
ENV BOTS=glitch

# Run the launcher, which starts one process per bot family:
CMD ["pnpm", "run", "start"]
