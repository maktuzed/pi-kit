# Changelog

## [Unreleased]

- Rebuilt repository documentation around Pi Roam: new `README.md`, `TZ.md`, `AGENTS.md`, `DIRECTION.md`, `docs/ARCHITECTURE.md`, `docs/OPEN-QUESTIONS.md` and READMEs for the target layout directories (`plugins/`, `skills/`, `mcp/`, `prompts/`, `instructions/`, `config/`, `scripts/`).
- Removed the 50-language `docs/i18n/` translations, `scripts/check-i18n.py`, the `check:i18n` script and its CI step.
- Removed the experimental standalone CLI toolkit, its dispatcher skill, and the associated build/test/install pipeline; restored Pi's four built-in tools (`read`, `bash`, `edit`, `write`) as the baseline.
- Removed `/minimal` and lean single/two-tool prompt profiles; `prompt` now keeps the baseline prompt and the four-tool default.
- Made `compaction-plus` and `roi` native-tool only; shared generic output helpers live in `shared/tool-output.ts`.
- Updated package contents, docs, i18n checks, CI and offline benchmark smoke to match the lean package.
- Removed the unused Terminal-Bench runner, manual benchmark compare helper, dead export surfaces, and duplicate RDD test alias.

## [0.3.2] - 2026-12-29

- Add `npm run check:package`: packs the tarball, verifies contents/skills/changelog, and checks `pi install` offline.
- Make RDD and other skills use relative paths and treat `metacognitive-autonomy` as optional.
- Make `thinking-levels` work for any provider with a `baseUrl`; add optional `PI_THINKING_PROVIDERS` allowlist.
- Add `/roi [dir]`; make the ROI CLI/UI tolerate missing directories and malformed JSONL, and respect `PI_ROI_DIR` when called without arguments.
- Make `/handoff` use effective Pi `compaction` settings, including per-model overrides, instead of only `DEFAULT_COMPACTION_SETTINGS`.
- Add deterministic offline benchmark mode (`npm run bench:offline`, `--task`, local mock server) and stop reading `~/.pi/agent/models.json`; document it.
- Add CI package smoke, offline bench smoke, Node `>=22` engine metadata, root changelog, and updated architecture/README/AGENTS docs.
