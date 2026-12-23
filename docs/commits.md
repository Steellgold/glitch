# Commits

Format: Conventional Commits in English.

```text
<type>(<scope>): <summary>
```

## Rules

- One type and one scope per commit.
- Summary: imperative, lowercase first letter or digit, no trailing period or `!`, 72 characters max, ASCII only.
- No emoji.
- Body optional: explain why.
- Breaking change: `!` after scope and `BREAKING CHANGE:` footer.

## Types

`feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`, `revert`

## Scopes

| Scope | Area |
| --- | --- |
| `glitch` | Glitch |
| `school` | School bots, NPCs, courses, voice |
| `shared` | `src/shared/` and launcher |
| `config` | Environment variables and deployment config |
| `infra` | Hooks, scripts, Docker, CI, tooling |
| `docs` | Documentation and agent instructions |
| `deps` | Dependencies |

## Examples

```text
refactor(school): colocate each NPC with its persona
fix(glitch): keep fallback replies when the model is unavailable
docs(infra): simplify repository documentation
refactor(config)!: prefix bot environment variables by family
```

## Hooks

Stored in `.githooks/`, installed by `pnpm run hooks:install` or `pnpm install`.

- `pre-commit`: lint-staged formats staged `src/**/*.ts` files with `scripts/format.ts`, then runs ESLint on them.
- `commit-msg`: validates the header with `scripts/validate-commit-message.ts`.
- `pre-push`: TypeScript check and unit tests.

CI validates commit messages with the same rules. Local bypass is possible with `--no-verify`, but CI still checks. English wording is reviewed manually.
