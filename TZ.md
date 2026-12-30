# TZ.md — Technical Specification

This file states goals and requirements only. No tasks, stories or checklists.

## 1. Purpose

Keep the package lean and centered on Pi's four built-in tools (`read`, `bash`, `edit`, `write`):

- extensions add compaction, handoff, telemetry, timeouts and thinking-level support;
- skills stay short and script-driven where executable checks help;
- no standalone CLI toolkit or custom implementation language is shipped.

## 2. Functional requirements

### FR-1 — Extensions
Each extension owns one concern, remains stateless or bounded in memory, and derives state from Pi events and the session log.

### FR-2 — Skills
Skills follow the tool/recipe split:

- **tool skills:** executable scripts carry the deterministic checks and tests;
- **recipe skills:** short, trigger-first instructions with no unnecessary scripts.

### FR-3 — Prompt
Keep the baseline prompt and the four built-in tool schemas. Do not duplicate tool names or descriptions in `<tools>`, and respect `customPrompt`.

### FR-4 — Packaging
The package ships only extensions, skills, shared/library modules, docs and tests. Installation works through `pi install git:github.com/maktuzed/pi-kit`.

### FR-5 — Tooling
Use Node.js >=22 and TypeScript for extensions and Python only for the RDD skill pipeline.

## 3. Non-functional requirements

### NFR-1 — Measurable ROI
Any change to the model-facing surface is A/B-tested via `bench/` or `bench/tb/` and kept or reverted by measured numbers.

### NFR-2 — Cache stability
History stays append-only; context hygiene derives from the session log and does not rewrite transcripts in place.

### NFR-3 — Compatibility
Existing extensions (`compaction-plus`, `handoff`, `prompt`, `connect-timeout`, `thinking-levels`, `roi`) and skills (`rdd`, `ponytail`, `write-a-skill`) keep working with the default four-tool set.

### NFR-4 — Safety
Never use `forceSystemPrompt`, `cancel: true` or `ctx.abort()`; internal errors are contained and never block a turn.

## 4. Verification

### Local gates
`npm test` runs style checks, granular `node --test` tests, AST import boundaries and the RDD pipeline. `npm run test:coverage` enforces 100% per-file lines, branches and functions.

### Packaging
`npm run check:package` packs the tarball and verifies offline installation with `pi install`.

### Benchmarks
`npm run bench:offline` runs deterministic local-mock tasks without a provider or `~/.pi/agent/models.json`.

### Documentation
`npm run check:i18n` checks links, structure, code blocks, counters and semantic markers across 50 translations.

## 5. Architecture

### Module boundaries

Plugin directories may import only their own files, `shared/`, `lib/`, `node:*` and the public Pi API. `shared/` modules must be reachable from at least two plugin zones; `lib/` has no runtime Pi dependency.

### Shared helpers

`shared/tool-output.ts` owns generic tool-output text extraction and read-range helpers used by `compaction-plus` and `roi`.

### Configuration

Environment variables and defaults live in `lib/config.ts` and are documented in `docs/ARCHITECTURE.md`.

## 6. Historical note

Earlier experiments with standalone CLI utilities and lean single-tool prompts were measured, then removed at owner request. The repository remains on Pi's four built-in tools and baseline prompt.
