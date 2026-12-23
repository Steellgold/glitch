# Repository instructions

One package, one Docker image on Coolify, several Discord bot families.

- `src/shared/`: common platform. Never import a bot family or put bot-specific behavior here.
- `src/bots/glitch/`, `src/bots/school/`: bot families. Never import each other. Read their local `AGENTS.md` before editing.
- Entrypoints: `src/launcher.ts`; `src/bots/glitch/main.ts`; `src/bots/school/supervisor.ts`; `src/bots/school/npc.ts`.
- Env prefixes: shared variables, `GLITCH_*`, `SCHOOL_*`. Document changes in `docs/development.md`.

Docs: [architecture](docs/architecture.md), [development](docs/development.md), [commits](docs/commits.md), [Glitch](docs/glitch.md), [School](docs/school.md).

## Commands

- Setup: `pnpm install --frozen-lockfile` (also installs Git hooks inside a checkout).
- After code changes: `pnpm run format --write`, `pnpm run lint`, `pnpm run ts:check`, `pnpm run test`, `pnpm run test:format`.
- Prettier (`scripts/format.ts`) owns layout for `src/`; do not re-enable conflicting ESLint stylistic rules.
- Dev: `pnpm run dev`; school: `pnpm run start:school`; Glitch: `pnpm run start:glitch`.
- Tests are colocated `*.test.ts` files and must not call Discord, models or external APIs.

## Language and prompts

- Code, identifiers, comments, logs, internal errors, docs and commits: English.
- Discord UI and bot outputs: French, unless an explicit output language is requested.
- Prompts and tool descriptions: English. Every prose prompt must set output language with `respondIn()` or the school AI client's `outputLanguage` (French by default).
- Change model prompts only when the user explicitly asks; preserve behavior otherwise.
- Generated course material uses the `outputLanguage` path; keep it when touching scripts or AI calls.

## Effect

The project uses Effect 4 TS. Before writing Effect code, read `node_modules/effect/AGENTS.md` completely.

- Run through `NodeRuntime.runMain` in entrypoints. Never call `Effect.runPromise`/`Effect.runSync` in app code; use `Effect.runPromiseWith` to cross from SDK callbacks.
- Use `Effect.fn("name")` for reusable effectful functions and `Effect.gen` for inline workflows.
- Validate with `Schema` from `effect`. Never import `zod` (ESLint enforces it).
- Define failures with `Schema.TaggedError` and `return yield* new SomeError(...)`; never `throw` inside Effect generators.
- Bound external calls. Retry only idempotent reads with `retryTransient`; never retry mutations.
- Keep a workflow in one top-to-bottom function; use early returns and avoid `else`.
- Prefer duplication over hasty abstractions. Services live in integrations as `Context.Service` with `layer` and `tryX`.
- Use `Clock`/`DateTime`, `Schedule`, `Effect.log*`, and each family's `env.ts` instead of raw globals.

## Commits and CI

- Follow [docs/commits.md](docs/commits.md): Conventional Commits, English, one type and scope per commit.
- Hooks in `.githooks/`: `pre-commit` formats and lints staged `src/**/*.ts` via lint-staged, `commit-msg` validates the header, `pre-push` runs typecheck and tests.
- Never commit or push unless the user explicitly asks. Never bypass hooks unless the user approves.
- CI runs commit validation, ESLint, typecheck and tests.

## Installations

Never install, upgrade or downgrade anything without explicit user approval. Give the exact command, package and version/source first; after approval run only that command. A later change needs new approval.

## Claude agents only

If you are Claude Code and `.agents/skills/` exists while `.claude/skills` does not, link it before starting (`ln -s ../.agents/skills .claude/skills` or a Windows junction), ensure `.gitignore` contains `**/.claude/`, and tell the user skills load next session. If `.agents/skills/` does not exist, do nothing and say nothing.
