# Glitch

Read [docs/glitch.md](../../../docs/glitch.md).

- Reply when explicitly `@` mentioned or directly replied to. Role mentions and `@everyone` do not count.
- Answer every Bloop message in the AGENTS category: max 3 per 5 minutes, input cut to 300 characters.
- No tools, no saved messages or users. Persistence is only `GLITCH_STATS_DB_PATH` (usage counters and excluded channels).
- Change prompts only when the user explicitly asks. Prompts live in `src/bots/glitch/chat/prompts.ts`, are English and require French via `respondIn()`.
- Discord-facing text stays French. Do not import `#school/*` or read `SCHOOL_*` variables.
