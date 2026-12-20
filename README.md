# Glitch

Glitch is a chaotic Discord bot. Mention it or reply to it and it answers with nonsense. It assists nobody, calls no tool and stores nothing.

## Architecture

When a message mentions the bot or replies to one of its messages, Glitch reads the last few messages of the channel (when the requester can read them) and asks the OpenRouter model for a short chaotic reply. It sends the reply without pinging anyone. It also answers Bloop, its friendly twin, in the AGENTS category, with a small rate limit. A cron job refreshes the OpenRouter quota.

The bot stores no messages and no user data: Discord is its only data source. It only keeps usage statistics (AI requests and tokens per provider) in a SQLite file, `STATS_DB_PATH`, readable with the `/stats` command. Mount a persistent volume on its folder to keep it across deployments.

## Development

Use Node.js and pnpm. Follow [AGENTS.md](AGENTS.md) when working with coding agents.

Enable the Message Content intent for your Discord bot. Set the service credentials in your environment or a local `.env` file. See [src/utils/env.ts](src/utils/env.ts) for variable descriptions and defaults.

| Command | Purpose |
| --- | --- |
| `pnpm install --frozen-lockfile` | Install dependencies from the lockfile. |
| `pnpm run dev` | Start the bot and restart it when source files change. |
| `pnpm run start` | Start the bot. |
| `pnpm run ts:check` | Check TypeScript types. |
| `pnpm run lint:fix` | Run ESLint and apply available fixes. |
| `pnpm run test` | Run the unit tests. |
