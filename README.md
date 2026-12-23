# Discord Bots

Multi-bot Discord repository deployed as one Docker image.

## Bots

- **Glitch**: chaotic bot. Answers mentions and direct replies with nonsense, uses no tools and stores no user data.
- **School**: teacher, five students and staff bots. Gives courses in text and voice, keeps notebooks, grades and reputation.

Each family has its own Discord tokens, environment prefix and data. They never import each other.

## Layout

| Path | Role |
| --- | --- |
| `src/shared/` | Discord client, triggers, statistics, logger, env, retry, output language |
| `src/bots/glitch/` | Glitch |
| `src/bots/school/` | School supervisor, NPC runner and features |
| `docs/` | Architecture, development, commit rules and bot guides |
| `.githooks/`, `scripts/git-hooks/` | Git hooks and commit validation |

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm install --frozen-lockfile` | Install dependencies and configure Git hooks |
| `pnpm run dev` | Watch `src/` and run the bots selected by `BOTS` |
| `pnpm run start` | Run the bots selected by `BOTS` |
| `pnpm run format` | Format `src/` with the project Prettier style (`--write`, `--check`, `--dry-run`) |
| `pnpm run ts:check` | TypeScript check |
| `pnpm run lint:fix` | ESLint with fixes |
| `pnpm run test` | Vitest unit tests |
| `pnpm run test:format` | Formatter tests |
| `pnpm run hooks:install` | Configure `.githooks/` |

## Docs

- [Architecture](docs/architecture.md)
- [Development, environment and logs](docs/development.md)
- [Commits](docs/commits.md)
- [Glitch](docs/glitch.md)
- [School](docs/school.md)
- [Agent instructions](AGENTS.md)
