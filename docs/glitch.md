# Glitch

Chaotic Discord bot. Answers with nonsense, assists nobody, has no tools, stores no user data.

## Triggers

- Direct `@` mention or direct reply to a Glitch message. Role mentions and `@everyone` do not count.
- Every message from Bloop (`1570496610612412436`) inside the AGENTS category, max 3 replies per 5 minutes, input cut to 300 characters.
- Never in an excluded channel.

When triggered, Glitch reads recent channel messages if the requester can read them, calls the model and replies without pings.

## Commands

| Command | Access | Effect |
| --- | --- | --- |
| `/salon-exclusion` | Owner | Exclude a channel |
| `/salon-reinclusion` | Owner | Re-include channels |
| `/stats` | Everyone | AI usage charts per provider |
| “Baromètre de gênance” | Context menu | Score how cringe a message is |
| “Modèle utilisé” | Context menu | Show the model behind a recent reply |

Discord command names and responses stay in French.

## AI

- Order: OpenRouter, Cloudflare Workers AI, BazaarLink.
- A cron refreshes OpenRouter quota; status switches to “en pause, plus de quota” when exhausted.
- Prompts live in `src/bots/glitch/chat/prompts.ts`, are written in English and require French output via `respondIn()`.
- Config: `GLITCH_*` variables, see [development.md](development.md).

## Data

- SQLite at `GLITCH_STATS_DB_PATH`: request and token counts per provider, plus excluded channels.
- No message content or user identity stored.

## Run

`BOTS=glitch` (default), `BOTS=glitch,school`, or `pnpm run start:glitch`. Glitch receives no `SCHOOL_*` variables.
