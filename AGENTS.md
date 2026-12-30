# AGENTS.md

Always-on context for this repository. Keep it short; details belong in `TZ.md`, `DIRECTION.md`, and `docs/ARCHITECTURE.md`.

## Goal

Build a lean Pi package on Pi's four built-in tools (`read`, `bash`, `edit`, `write`) plus small, stateless extensions and script-driven skills. Keep the baseline prompt; optimize only what the model sees and pays for.

## Rules

- **Unix contract for scripts:** one script does one thing; plain-text stdin/stdout; explicit exit codes; no hidden state; composable in bash.
- **Don't duplicate what the model already sees** in tool schemas / request (e.g. tool names in `<tools>`).
- **Measure before changing production behavior.** Use `bench/` (10 deterministic tasks) or `bench/tb/` (Terminal-Bench Docker). Apply prompt/model-facing changes only on explicit approval.
- **Respect `customPrompt`, no `forceSystemPrompt`, no `cancel: true`, no `ctx.abort()`.**
- Keep existing extensions stateless and derived from the session log.
- **Import boundaries:** enforced by `scripts/check-boundaries.mjs` in `npm test` (TypeScript AST import checks, import-cycle graph, `shared/` admission from ≥2 plugin zones, self-test) and `scripts/check-style.mjs`. Keep `shared/` minimal; `shared/` never imports a plugin. Tests are granular `node --test` cases; see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- **Polyglot pipeline:** `npm run test:polyglot` validates the RDD skill (`todo.py validate` + Python unittest); `npm run test:rdd` runs only the RDD pipeline.
- **Packaging and offline bench:** `npm run check:package` verifies the tarball and offline `pi install`; `npm run bench:offline` runs deterministic local-mock checks without a provider or `~/.pi/agent/models.json`.

## Verification

```bash
npm test
npm run test:coverage
npm run check:types
npm run check:style
npm run check:boundaries
npm run test:polyglot
npm run check:i18n
npm run check:package
npm run bench:offline
```
