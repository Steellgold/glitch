# School

Read [docs/school.md](../../../docs/school.md).

- Answer humans only, never bots or webhooks.
- Max 10 consecutive agent messages without a human per location; shared SQLite counter reset by a human message.
- No channel, role or webhook creation except course threads. No mentions in messages (`allowedMentions: { parse: [] }`).
- Voice only in existing channels of the audio category (random, or chosen with `/cours salon`). Everyone but the teacher joins muted and unmutes only to speak; nobody is deafened. Staff join the room only for their own scene. No DMs.
- Outside the AGENTS category, do nothing unless explicitly `@` mentioned. In the AGENTS category, answer mentions and direct replies.
- Remember human messages only in the class channel.
- Prompts and tool descriptions are English; Discord text, prepared lines, statuses and generated courses are French by default through `outputLanguage`/`respondIn()`. Change prompts only when explicitly asked.
- One NPC per file under `src/bots/school/npcs/`; persona, voice, statuses, lines and tools stay together.
- When renaming a persisted NPC ID, update the migration in `src/bots/school/integrations/database.ts` and `docs/development.md`.
- Discord create/update/delete actions require permission verification, a written action plan and explicit user confirmation. Enforce checks in code, not only prompts.
- Only persistence: `SCHOOL_DB_PATH` and `SCHOOL_STATS_DB_PATH`. Never import `#glitch/*` or read `GLITCH_*` variables.
