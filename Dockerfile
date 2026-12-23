FROM node:26-alpine
WORKDIR /app

# Fonts for the charts of /stats (Alpine ships none):
RUN apk add --no-cache fontconfig ttf-dejavu

# Voices of the school bots: ffmpeg, the Piper text-to-speech binary (built for glibc, hence gcompat on Alpine) and its French voices:
RUN apk add --no-cache curl gcompat libstdc++
# ffmpeg pulls about a hundred packages: retry once, apk sometimes fails with an I/O error on a busy build disk:
RUN apk add --no-cache ffmpeg || (sleep 5 && apk add --no-cache ffmpeg)
RUN mkdir -p /opt/piper /opt/voices \
  && curl -fsSL https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz | tar -xz -C /opt \
  && for voice in gilles/low/fr_FR-gilles-low siwis/low/fr_FR-siwis-low siwis/medium/fr_FR-siwis-medium upmc/medium/fr_FR-upmc-medium mls/medium/fr_FR-mls-medium tom/medium/fr_FR-tom-medium; do \
    curl -fsSL -o /opt/voices/$(basename $voice).onnx https://huggingface.co/rhasspy/piper-voices/resolve/main/fr/fr_FR/$voice.onnx \
    && curl -fsSL -o /opt/voices/$(basename $voice).onnx.json https://huggingface.co/rhasspy/piper-voices/resolve/main/fr/fr_FR/$voice.onnx.json; \
  done
ENV PIPER_BINARY=/opt/piper/piper VOICES_DIR=/opt/voices TTS_ENGINE=piper

# Install PNPM:
RUN npm install -g pnpm@11.25.0

# Install dependencies:
COPY ./package.json ./pnpm-lock.yaml ./pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# Copy all folders and files:
COPY . .

# Bots to run in this container, comma separated (glitch, school):
ENV BOTS=glitch

# Run the launcher, which starts one process per bot family:
CMD pnpm run start
