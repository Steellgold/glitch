FROM node:26-alpine
WORKDIR /app

# Fonts for the charts of /stats (Alpine ships none):
RUN apk add --no-cache fontconfig ttf-dejavu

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
