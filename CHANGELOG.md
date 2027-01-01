# Changelog

## [Unreleased]

- Repository rebuilt as a Pi Roam-only workshop: removed the Pi CLI extensions (`compaction-plus`, `handoff`, `prompt`, `connect-timeout`, `thinking-levels`, `roi`), `ponytail`, legacy `lib/`, `shared/`, `test/`, `bench/`, old `scripts/`, empty target directories (`mcp/`, `prompts/`, `instructions/`, `config/`) and the 50-language `docs/i18n/` + `check:i18n` tooling. The last Pi CLI release remains 0.3.2 in git history.
- Kept two skills under `skills/`: `rdd/` and `write-a-skill/`.
- Added one-command install (`npm run install:pi` / `scripts/install.mjs`): adds the repo root (Chord layout C, `chord.plugins`) as one folder plugin source to the running Pi Roam (or runs `pi-roam apply` for an existing source) and verifies every plugin listed in `chord.plugins` is loaded; installs skills into `~/.config/pi/skills/` as symlinks (or copies with `--copy`) with `--dry-run`, `--force`, `--skills-only`, `--plugin-only`, `--skills-dir`.
- Added starter Pi Roam plugin `plugins/compaction/` (`maktuzed.compaction` 0.1.0): `plugin.json`, `plugin.ts`, `hooks.ts` (`decideCompaction` + `beforeCompact` on Durable's `CompactionTask`), `worker.ts` (always-installed `maktuzed.compaction.hooks` extension via `HarnessPlugins`), `test/hooks.test.ts`, `README.md`, `CHANGELOG.md`, `docs/plan.md`.
- `maktuzed.compaction` now answers `beforeCompact` with a deterministic archive summary and no LLM call: user/assistant text verbatim, thinking dropped, tool calls/results condensed head+tail, previous summary split into blocks and carried forward without nesting (a summary made before our archive stays verbatim with an older-summary label), archive capped to a share of the model context window. On overflow the oldest tool blocks are omitted with a marker, old omission markers fold into one cumulative marker, and user/assistant messages stay verbatim; head+tail truncation applies only when dialogue alone overflows. Tests cover the archive and real `Conversation.compact` on synthetic dialogues through `testServer` + `testHarness` with a faux model (no summarizer call, archive carry-forward, overflow keeping a middle user message, and repeated overflow collapsing markers into one).
- Added `plugins/interrupt/` (`maktuzed.interrupt`): a web facet (`web.tsx`). While an agent conversation is busy, plain Enter in the session composer aborts the current run (like Stop) and immediately sends the typed message as a new run instead of queueing it as steer. Text, chips, attachments, mentions and model are preserved; if the abort fails, the message goes the normal way. Alt+Enter (Queue/followUp), idle Enter, sending to people/chat mode, Stop and `maktuzed.compaction` are unchanged.
- Rebuilt root tooling for Pi Roam plugin work: `package.json` with `chord.plugins`, `@earendil-works/pi-roam` 1.12.0 peer/dev, Biome 2.3.5, TypeScript 7.1.1-rc, Node >= 26.15.1, npm lockfile; `tsconfig.json` and `biome.json` extend Pi Roam plugin configs; CI/release workflows run format/check/test on Node 26.
- Rewrote `README.md`, `TZ.md`, `AGENTS.md`, `DIRECTION.md`, `docs/ARCHITECTURE.md`, `docs/OPEN-QUESTIONS.md`, directory READMEs and `THIRD_PARTY_NOTICES.md` to match the current Pi Roam-only scope.

## [0.3.2] - 2026-12-29

- Add `npm run check:package`: packs the tarball, verifies contents/skills/changelog, and checks `pi install` offline.
- Make RDD and other skills use relative paths and treat `metacognitive-autonomy` as optional.
- Make `thinking-levels` work for any provider with a `baseUrl`; add optional `PI_THINKING_PROVIDERS` allowlist.
- Add `/roi [dir]`; make the ROI CLI/UI tolerate missing directories and malformed JSONL, and respect `PI_ROI_DIR` when called without arguments.
- Make `/handoff` use effective Pi `compaction` settings, including per-model overrides, instead of only `DEFAULT_COMPACTION_SETTINGS`.
- Add deterministic offline benchmark mode (`npm run bench:offline`, `--task`, local mock server) and stop reading `~/.pi/agent/models.json`; document it.
- Add CI package smoke, offline bench smoke, Node `>=22` engine metadata, root changelog, and updated architecture/README/AGENTS docs.
