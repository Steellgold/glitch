# Development

## Requirements

- Node.js 26
- pnpm 11
- Git for hooks
- Discord bots with the Message Content intent enabled

## Setup

```sh
pnpm install --frozen-lockfile
```

`prepare` configures `core.hooksPath` to `.githooks` inside a Git checkout.

## Scripts

| Command | Purpose |
| --- | --- |
| `pnpm run dev` | Watch `src/` and run the launcher |
| `pnpm run start` | Run the launcher |
| `pnpm run start:glitch` | Run Glitch directly |
| `pnpm run start:school` | Run the school supervisor directly |
| `pnpm run format` | Format `src/` (`--write`, `--check` or `--dry-run`) |
| `pnpm run test:format` | Formatter tests |
| `pnpm run lint` | ESLint check |
| `pnpm run lint:fix` | ESLint with fixes |
| `pnpm run ts:check` | TypeScript check |
| `pnpm run test` | Vitest unit tests |
| `pnpm run hooks:install` | Install Git hooks from `.githooks/` |

After code changes run `pnpm run format --write`, `pnpm run lint`, `pnpm run ts:check`, `pnpm run test` and `pnpm run test:format`. Prettier owns layout; conflicting ESLint stylistic rules are disabled in `eslint.config.js`.

## Environment variables

### Shared

| Variable | Required | Default | Role |
| --- | --- | --- | --- |
| `BOTS` | No | `glitch` | Comma-separated families: `glitch`, `school` or `glitch,school` |
| `CLOUDFLARE_ACCOUNT_ID` | No | — | Cloudflare Workers AI account |
| `CLOUDFLARE_API_TOKEN` | No | — | Cloudflare Workers AI token |
| `SHUTDOWN_GRACE_SECONDS` | No | `0` | Platform grace period between `SIGTERM` and `SIGKILL`; 5 seconds are kept as safety margin, 10 seconds are used when unset |

### Glitch

| Variable | Required | Default | Role |
| --- | --- | --- | --- |
| `GLITCH_BOT_TOKEN` | Yes | — | Glitch Discord token |
| `GLITCH_BOT_NAME` | Yes | — | Bot name in model instructions |
| `GLITCH_OPENROUTER_API_KEY` | Yes | — | OpenRouter key |
| `GLITCH_OPENROUTER_MODEL` | No | `deepseek/deepseek-v4.1-flash-1017` | OpenRouter model |
| `GLITCH_BAZAARLINK_API_KEY` | No | — | BazaarLink fallback key |
| `GLITCH_CLOUDFLARE_DAILY_NEURON_BUDGET` | No | `3000` | Daily Cloudflare neuron cap |
| `GLITCH_STATS_DB_PATH` | No | `data/stats.sqlite` | Stats and excluded channels SQLite file |

### School

| Variable | Required | Default | Role |
| --- | --- | --- | --- |
| `SCHOOL_TEACHER_BOT_TOKEN` | Yes | — | Teacher token; required to start any school bot |
| `SCHOOL_STUDENT_1_BOT_TOKEN` … `SCHOOL_STUDENT_5_BOT_TOKEN` | No | — | Léo, Mia, Tom, Zoé, Max |
| `SCHOOL_STAFF_{CPE,NURSE,LIBRARIAN,COOK,CARETAKER}_BOT_TOKEN` | No | — | Core staff |
| `SCHOOL_STAFF_{PRINCIPAL,SECRETARY,PREFECT,COACH,PSYCHOLOGIST,TECHNICIAN}_BOT_TOKEN` | No | — | Optional staff |
| `SCHOOL_DB_PATH` | No | `data/school.sqlite` | School SQLite database |
| `SCHOOL_STATS_DB_PATH` | No | `data/school-stats.sqlite` | School AI stats SQLite file |
| `SCHOOL_EXCLUDED_CHANNEL_IDS` | No | empty | Comma-separated channels where the school stays silent |
| `SCHOOL_SOUNDS_DIR` | No | `data/sounds` | Alert sound files |
| `SCHOOL_GATEWAY_API_KEY` | No | — | Vercel AI Gateway key |
| `SCHOOL_AI_MODEL` | No | `deepseek/deepseek-v4.1-flash-1214` | Vercel AI Gateway model |
| `SCHOOL_EXA_API_KEY` | No | — | Exa web search key |
| `SCHOOL_DISABLE_AI` | No | `false` | Canned replies without model calls |
| `SCHOOL_VOICE_ENABLED` | No | `false` | Enable voice courses |
| `SCHOOL_TTS_ENGINE` | No | `none` | `none` or `piper` |
| `SCHOOL_PIPER_BINARY` | No | `piper` | Piper binary path |
| `SCHOOL_VOICES_DIR` | No | `assets/voices` | Piper voice models |
| `SCHOOL_AUDIO_DIR` | No | `data/audio` | Audio cache |
| `SCHOOL_GLITCH_BOT_ID` | No | — | Glitch bot ID for lie detection |

Internal child-process variables set by the supervisor: `SCHOOL_ACTIVE_NPCS`, `SCHOOL_NPC_ID`, `SCHOOL_NPC_TOKEN`. Do not set them manually.

### Old variable names

Old names are no longer read. Update the deployment variables before starting this version.

| Old | New |
| --- | --- |
| `DISCORD_BOT_TOKEN` | `GLITCH_BOT_TOKEN` |
| `DISCORD_BOT_NAME` | `GLITCH_BOT_NAME` |
| `OPENROUTER_API_KEY` | `GLITCH_OPENROUTER_API_KEY` |
| `OPENROUTER_MODEL` | `GLITCH_OPENROUTER_MODEL` |
| `BAZAARLINK_API_KEY` | `GLITCH_BAZAARLINK_API_KEY` |
| `CLOUDFLARE_DAILY_NEURON_BUDGET` | `GLITCH_CLOUDFLARE_DAILY_NEURON_BUDGET` |
| `STATS_DB_PATH` | `GLITCH_STATS_DB_PATH` |
| `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `SHUTDOWN_GRACE_SECONDS` |
| `PROFESSEUR_BOT_TOKEN` | `SCHOOL_TEACHER_BOT_TOKEN` |
| `ELEVE_1_BOT_TOKEN` … `ELEVE_5_BOT_TOKEN` | `SCHOOL_STUDENT_1_BOT_TOKEN` … `SCHOOL_STUDENT_5_BOT_TOKEN` |
| `PERSONNEL_CPE_BOT_TOKEN` | `SCHOOL_STAFF_CPE_BOT_TOKEN` |
| `PERSONNEL_INFIRMIERE_BOT_TOKEN` | `SCHOOL_STAFF_NURSE_BOT_TOKEN` |
| `PERSONNEL_DOCUMENTALISTE_BOT_TOKEN` | `SCHOOL_STAFF_LIBRARIAN_BOT_TOKEN` |
| `PERSONNEL_CANTINIER_BOT_TOKEN` | `SCHOOL_STAFF_COOK_BOT_TOKEN` |
| `PERSONNEL_CONCIERGE_BOT_TOKEN` | `SCHOOL_STAFF_CARETAKER_BOT_TOKEN` |
| `PERSONNEL_PROVISEUR_BOT_TOKEN` | `SCHOOL_STAFF_PRINCIPAL_BOT_TOKEN` |
| `PERSONNEL_SECRETAIRE_BOT_TOKEN` | `SCHOOL_STAFF_SECRETARY_BOT_TOKEN` |
| `PERSONNEL_SURVEILLANT_BOT_TOKEN` | `SCHOOL_STAFF_PREFECT_BOT_TOKEN` |
| `PERSONNEL_COACH_BOT_TOKEN` | `SCHOOL_STAFF_COACH_BOT_TOKEN` |
| `PERSONNEL_PSYCHOLOGUE_BOT_TOKEN` | `SCHOOL_STAFF_PSYCHOLOGIST_BOT_TOKEN` |
| `PERSONNEL_TECHNICIEN_BOT_TOKEN` | `SCHOOL_STAFF_TECHNICIAN_BOT_TOKEN` |
| `AI_GATEWAY_API_KEY` | `SCHOOL_GATEWAY_API_KEY` |
| `EXA_API_KEY` | `SCHOOL_EXA_API_KEY` |
| `TTS_ENGINE` | `SCHOOL_TTS_ENGINE` |
| `PIPER_BINARY` | `SCHOOL_PIPER_BINARY` |
| `VOICES_DIR` | `SCHOOL_VOICES_DIR` |
| `GLITCH_BOT_ID` | `SCHOOL_GLITCH_BOT_ID` |

Shared `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `BOTS` are unchanged.

### School database migration

Opening the school database renames former French NPC IDs to English (`professeur` → `teacher`, `infirmiere` → `nurse`, `documentaliste` → `librarian`, `cantinier` → `cook`, `concierge` → `caretaker`, plus optional staff). Notebooks, grades and reputation are kept. Voice clips are cached under the NPC ID and regenerate on demand.

## Logs

Every line is prefixed by its source:

| Prefix | Source |
| --- | --- |
| `[launcher]` | Family launcher and restarts |
| `[glitch]` | Glitch |
| `[school]` | School supervisor and course director |
| `[school:teacher]`, `[school:leo]`, … | One school NPC process |

In Coolify, search or filter logs with the prefix, for example `[school:teacher]` or `[glitch]`. Node deprecation warnings from the SWC loader are disabled in scripts and child processes.

## Tests

Vitest runs `src/**/*.test.ts`. Use `@effect/vitest` and `TestClock` for time-dependent Effect code.

## Docker and Coolify

The `Dockerfile` uses BuildKit cache mounts.

Layers, from most stable to least stable:

1. Alpine packages: fonts, curl, gcompat, libstdc++.
2. Piper binary and six French voice models, cached in a BuildKit mount and copied to `/opt`.
3. pnpm and dependencies, with a pnpm store cache mount.
4. `tsconfig.json` and `src/`.

A source-only change only recopies `src/`. `.dockerignore` removes `node_modules`, `.git`, tests, docs, data and editor files from the build context. If Coolify prunes the builder cache, the first build repopulates it; later builds reuse it. Local check: a second identical build completes in about 2 seconds with all layers cached.
