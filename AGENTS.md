# AGENTS.md

Always-on context for this repository. Keep it short; details belong in `TZ.md`, `DIRECTION.md`, and `docs/ARCHITECTURE.md`.

## Goal

Build a minimal Pi harness: **one tool (`bash`) + our own small CLI/MCP utilities and script-driven skills, written in [Blood](https://github.com/anomalyco/blood)**. A short prompt; the model works through tested utilities with a plain-text contract.

## Rules

- **Language for new utilities: Blood.** Use `blood-0.0.25` for this project (system `blood` stays 0.0.23 for other software). `blood-0.0.25 test` in the inner loop; `blood-0.0.25 check` + `blood-0.0.25 lint` as the finish gate; `blood-0.0.25 build` -> `bin/blk-*`. Read `blood/SKILL.md` (snapshot of upstream `skills/blood`) before writing `.blood` code (pre-alpha, no back-compat before 1.0).
- **Unix contract:** one utility does one thing; stdin/stdout plain text; explicit exit codes; no hidden state; composable in bash.
- **Don't duplicate what the model already sees** in tool schemas / request (e.g. tool names in `<tools>`).
- **Measure before changing production behavior.** Use `bench/` (10 deterministic tasks) or `bench/tb/` (Terminal-Bench Docker). Apply prompt/model-facing changes only on explicit approval.
- **Respect `customPrompt`, no `forceSystemPrompt`, no `cancel: true`, no `ctx.abort()`.**
- Keep existing extensions stateless and derived from the session log.
- **Import boundaries:** enforced by `scripts/check-boundaries.mjs` in `npm test` (TypeScript AST import checks, import-cycle graph, `shared/` admission from ≥2 plugin zones, self-test) and `scripts/check-style.mjs`. Keep `shared/` minimal; `shared/` never imports a plugin. Tests are granular `node --test` cases; see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- **Polyglot pipeline:** Blood 0.0.25 is pinned; `npm run build:blk` rebuilds `bin/blk-*` from `*.blood` (git ignores binaries, `prepack` builds them), and `npm run test:polyglot` runs Blood package tests, `blk-toolkit` contract tests, and RDD Python validation/unittest.

## Verification

```bash
npm test
npm run test:coverage
npm run check:types
npm run check:style
npm run check:boundaries
npm run test:polyglot
npm run check:i18n
```
