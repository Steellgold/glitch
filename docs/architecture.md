# Architecture

## Layout

```text
src/
├─ launcher.ts
├─ shared/
│  ├─ ai/              Cloudflare models, neuron budget
│  ├─ discord/         client, permissions, typing
│  ├─ stats/           SQLite stats, command, charts, exports
│  ├─ env.ts
│  ├─ language.ts
│  ├─ logger.ts
│  ├─ retry.ts
│  └─ triggers.ts
└─ bots/
   ├─ glitch/
   │  ├─ main.ts
   │  ├─ env.ts
   │  ├─ chat/          AI chat, model, prompts, reply workflow
   │  ├─ commands/
   │  ├─ features/
   │  ├─ integrations/
   │  └─ utils/
   └─ school/
      ├─ supervisor.ts  supervisor + course director process
      ├─ npc.ts        one NPC process
      ├─ env.ts
      ├─ ipc.ts
      ├─ npcs/         definition, registry, one file per NPC
      ├─ features/     courses, chat, commands, charter, notebook, config, voice
      ├─ runtime/
      ├─ tools/
      ├─ supervisor/
      └─ integrations/ database, AI client, Exa
```

## Boundaries

- One package, one Docker image, one deployment.
- `src/shared/` never imports a bot family and contains no bot-specific theme or behavior.
- Bot families never import each other.
- `integrations/` holds external services and persistence; `features/` holds domain workflows.
- Tests sit next to their module as `<module>.test.ts` and do not call Discord, models or external APIs.
- Aliases: `#shared/*`, `#glitch/*`, `#school/*`. ESLint enforces boundaries and the `Schema`-only rule (no `zod`).

## Processes

- `src/launcher.ts` reads `BOTS` (`glitch` by default) and starts selected families with only their prefixed env variables plus shared ones.
- Glitch runs one process: `src/bots/glitch/main.ts`.
- School runs `src/bots/school/supervisor.ts` without a Discord token, plus one `src/bots/school/npc.ts` child per enabled NPC.
- The teacher token is mandatory. Other NPCs start after the teacher is ready; if the teacher stops, all school bots stop.
- The supervisor gives each child only `SCHOOL_NPC_TOKEN`; other `SCHOOL_*_BOT_TOKEN` variables are removed.

## Language

| Content | Language |
| --- | --- |
| Code, filenames, identifiers, comments, logs, internal errors, docs, commits | English |
| Discord commands, buttons, statuses, replies, displayed errors, spoken lines | French |
| Prompts and tool descriptions | English |
| Generated replies and courses | French by default |

- Every prose-producing prompt sets the output language with `respondIn()` or the school AI client's `outputLanguage`.
- Course script generation accepts `outputLanguage` and passes it to the AI client.
- No automatic language detection and no UI translation layer.

## Environment

- Shared: `BOTS`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `SHUTDOWN_GRACE_SECONDS`.
- Glitch: `GLITCH_*`.
- School: `SCHOOL_*`.
- The launcher strips variables belonging to unselected families.

## Adding a bot

1. Create `src/bots/<name>/main.ts` and `env.ts` with a `<NAME>_` env prefix.
2. Add entry and prefix to `src/launcher.ts`.
3. Add alias and ESLint boundary rules in `tsconfig.json`, `vitest.config.ts`, `eslint.config.js`.
4. Add `src/bots/<name>/AGENTS.md` and `docs/<name>.md`.

## Adding a school NPC

1. Add one file under `src/bots/school/npcs/{students,staff,optional}/` with identity, persona, voice, statuses, lines and tools.
2. Export it from the folder's `index.ts`.
3. Use an English persona; the AI client appends the French output instruction.
