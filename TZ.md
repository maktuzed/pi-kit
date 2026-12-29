# TZ.md — Technical Specification

This file states goals and requirements only. No tasks, stories or checklists (those live in `TODO.md` once we open a stage).

## 1. Purpose

Replace a broad built-in tool set and a long prompt with a minimal harness:

- **One tool for the model: `bash`** (+ MCP servers we explicitly enable).
- **Our own utilities, MCP servers and skills** implementing file operations, search, validation, telemetry, and domain workflows.
- **Implementation language: [Blood](https://github.com/anomalyco/blood)** for all new utilities and MCP servers.

## 2. Functional requirements

### FR-1 — Utility contract
Every utility is a standalone executable with:
- one responsibility;
- plain-text stdin/stdout, data only on stdout, diagnostics on stderr, structured output only when explicitly requested (`--json`);
- documented, test-covered exit codes: `0` success; `1` runtime/IO failure (or no matches for `blk-grep`); `2` bad input (usage, missing/ambiguous/not-found target; all errors for `blk-grep`);
- deterministic behavior — identical input yields identical output;
- no hidden state; all state is in files or the session log.

### FR-2 — Required utility set (phase 1)
Replacing built-in `read` / `edit` / `write` / search:
- `blk-read <path> [offset] [limit]` — read with explicit range and truncation note;
- `blk-edit <path> --old <text> --new <text>` — exact, unique replacement (exit 2 on ambiguity);
- `blk-write <path>` — create or overwrite from stdin;
- `blk-find` / `blk-grep` — deterministic recursive path matching and literal search.

### FR-3 — Skills
New skills follow the tool/recipe split:
- **tool skills:** ≥90% of lines are executable scripts (Blood binaries or scripts), plus tests and planted bad-artifact tests;
- **recipe skills:** 0% scripts allowed if short and trigger-first.

### FR-4 — MCP servers
MCP servers are thin adapters over Blood utilities, not parallel implementations. A server exposes the same contract as its CLI counterpart. Enable only servers that are actually needed; do not reintroduce a large tool schema surface.

### FR-5 — Prompt
The system prompt contains only:
- the runtime description (short, ~130 words);
- the list of available utilities/MCP capabilities;
- the meter line (if enabled).
Tool schemas, guidelines and rules are not duplicated in the prompt.

## 3. Non-functional requirements

### NFR-1 — Measurable ROI
Any change to the model-facing surface is A/B-tested via `bench/` or `bench/tb/`:
- LLM calls, tool calls, errors, total tokens, cache hit rate, pass rate;
- keep or revert by measured numbers, not by feel.

### NFR-2 — Cache stability
History stays append-only; no in-place transcript rewriting that breaks the prompt cache. Context hygiene derives from the session log.

### NFR-3 — Compatibility
Existing extensions (`compaction-plus`, `connect-timeout`, `thinking-levels`, `roi`) and skills (`rdd`, `ponytail`, `write-a-skill`) keep working; a bash-only profile is opt-in until verified.

### NFR-4 — Blood pre-alpha awareness
Blood is pre-alpha with no back-compat before 1.0. Pin compiler version, keep utilities small and well-tested, and attribute upstream per `THIRD_PARTY_NOTICES.md`.

## 4. Language and toolchain

- New utilities and MCP servers: **Blood 0.0.25** (`blood-0.0.25 test`, `blood-0.0.25 check`, `blood-0.0.25 lint`, `blood-0.0.25 build`). System `blood` 0.0.23 is left untouched for other software.
- Existing extension/test harness: TypeScript/Node (`npm test`) — unchanged until replaced.
- Documentation: `README.md`, `AGENTS.md`, `TZ.md`, `DIRECTION.md` + `docs/i18n/`.

## 5. Implemented (phase 1, first utility)

- `blk-read` — Blood package `blk-read/`, compiled binary `bin/blk-read`.
  - Contract: `blk-read <path|-> [--offset N] [--limit N]`, stdout = exact selected text, stderr = diagnostics/truncation notice, exit 0 = ok, 2 = bad args / missing file / directory, 1 = IO / malformed UTF-8.
  - `blk-read -` reads stdin; every `blk-*` accepts `--help`/`-h` on stdout with exit 0 and POSIX `--` to end option parsing (paths/patterns may start with `-`).
  - `blood test` (14 tests), `blood check`, `blood lint` (0 findings), `blood build` all pass.
  - Verified in a **separate `pi -p --tools bash --no-extensions` session** (without touching the working session's tools).

- `blk-edit` — Blood 0.0.25 package `blk-edit/`, compiled binary `bin/blk-edit`.
  - Contract: `blk-edit <path> --old <text> --new <text>`, exact unique replacement; exit 0 = ok, 2 = bad args / missing file / old text not found or not unique, 1 = IO / not writable / malformed UTF-8.
  - `blood-0.0.25 test` (12 tests), `check`, `lint` (0 findings), `build` all pass.
  - Verified in a separate `pi -p --tools bash --no-extensions` session.

- `blk-write` — Blood 0.0.25 package `blk-write/`, compiled binary `bin/blk-write`.
  - Contract: `blk-write <path>` reads stdin verbatim and creates/overwrites the file; exit 0 = ok, 2 = bad args / missing parent / directory, 1 = IO / not writable / malformed UTF-8 error.
  - `blood-0.0.25 test` (6 tests), `check`, `lint` (0 findings), `build` all pass.
  - Verified in a separate `pi -p --tools bash --no-extensions` session.

- `blk-find` — Blood 0.0.25 package `blk-find/`, binary `bin/blk-find`.
  - Contract: `blk-find <glob> [root]` (`*`, `prefix*`, `*suffix`), recursive, sorted deterministic output, skips hidden; exit 0 = ok (including no matches), 2 = bad args / missing root, 1 = IO error.
  - `blood-0.0.25 test` (6 tests), `check`, `lint` (0 findings), `build` pass; verified in separate bash-only Pi.
- `blk-grep` — Blood 0.0.25 package `blk-grep/`, binary `bin/blk-grep`.
  - Contract: `blk-grep <pattern> [root]`, recursive literal substring search, sorted paths, `path:line:text`, skips hidden and non-UTF-8 files; exit 0 = matches, 1 = no matches, 2 = bad args / missing root / IO error.
  - `blood-0.0.25 test` (6 tests), `check`, `lint` (0 findings), `build` pass; verified in separate bash-only Pi (bad-path found and fixed binary-file crash).

- `blk-toolkit` — tool skill dispatching all five `blk-*` binaries through a transparent `exec` wrapper (`scripts/blk-toolkit.sh`, no duplicate validation) + `scripts/test_blk_toolkit.sh` (50 contract tests for streams, `~`, `--` end-of-options, read-only guards and exit codes); `getSkills()` 0 diagnostics, verified in separate bash-only Pi. `scripts/build-blk.sh` supports `--help` and a `BLOOD=` compiler override; CI builds and tests the Blood binaries, and release attaches a Linux x86_64 tarball; `bin/` is gitignored.

## 6. A/B of bash-only `blk` profile (3 Terminal-Bench Docker tasks)

`bench/tb/run.mjs --variant blk` (86-word prompt, `--tools bash`, `blk-*` in PATH) vs `baseline`:

| metric | baseline | blk |
|---|---:|---:|
| promptTokens | 299 | 186 (-37.8%) |
| calls | 16 | 21 |
| tools | 19 | 19 |
| errors | 2 | 1 |
| totalTokens | 112,970 | 158,778 (+40.5%) |
| cacheHitRate | 40% | 53% |
| pass | 1/3 | 2/3 |

On `farm-16k/deepseek-v4.1-flash-free` the bash-only profile is slightly more accurate but ~40% more expensive; no production tool set change applied.

### blk-read v2 (production contract)

- `--json` (`@derive(std.Json)`): `{"path","offset","total_lines","lines","truncated","trailing_newline"}`.
- `--max-bytes N` (default 16 KiB); truncation notice `[Showing lines X-Y of N. Use --offset M to continue.]` goes to stderr, keeping stdout pure data.
- `~` expansion, directory / binary / bad-arg guards, exact trailing-newline handling (including missing final newline and empty final line).
- 14 Blood unit tests + 50 `blk-toolkit` contract tests; `check`, `lint` (0 findings), `build` pass; exact stream verification in `test_blk_toolkit.sh`.

### Production upgrade of all five utilities (v2)

| Utility | Added |
|---|---|
| `blk-read` | `--json`, `--max-bytes` (16 KiB), truncation notice on stderr, `~`, `--`, 14 tests |
| `blk-edit` | `--dry-run`, `--json`, exit 2 = not found / not unique, writable check, `~`, `--`, 12 tests |
| `blk-write` | `--dry-run`, `--json`, `--backup`, parent-dir guard, `~`, `--`, 6 tests |
| `blk-find` | `--type f\|d`, `--max-depth`, `--hidden`, `**`, always sorted, `~`, `--`, 6 tests |
| `blk-grep` | `-i`, `-l`, `-n`, `--json`, `--max-count`, `--hidden`, sorted paths, `--`, 6 tests |

`blk-toolkit`: transparent `exec` dispatcher with 50 contract tests covering `--` end-of-options, stdout/stderr separation, exact bytes, `~`, dead flags and exit codes; 0 skills diagnostics. All `blood-0.0.25 check`/`lint`/`test`/`build` pass with 0 lint findings (44 Blood unit tests total).

## 7. A/B of v2 `blk` profile on 10 medium-hard Terminal-Bench tasks

`bench/tb/` (10 tasks, all ORACLE OK, no timeouts, full finish), `farm-16k/deepseek-v4.1-flash-free`:

| metric | baseline | blk (v2) | delta |
|---|---:|---:|---:|
| pass | 7/10 | **10/10** | +3 |
| promptTokens | 299 | 186 | -37.8% |
| calls | 80 | 83 | +3.8% |
| tools | 84 | 74 | -11.9% |
| input | 376,500 | 287,374 | -23.7% |
| totalTokens | 799,695 | 796,047 | -0.5% |
| cacheHitRate | 51% | 62% | +11 pp |
| ms | 689,352 | 762,953 | +10.7% |

v2 utilities won on quality at effectively equal token cost; production tool set unchanged pending owner decision.

### v3 experiment (reverted)

`blk-read` v3 (`--grep`, `--tail`) and `blk-grep` v3 (`-C/-A/-B`, `--count`) were tested on the same 10 medium-hard tasks: 6/10 pass, 597,150 tokens (-25% vs v2), 672,552 ms (-11.8%). Lower cost did not compensate for 10/10 -> 6/10 quality regression; both utilities were reverted to v2, `blk-toolkit` back to 25 tests (now 50 contract tests).

### Measurement reliability
- `bench/tb/run.mjs`: saves JSON after every task, supports `--resume` and `--repeats N`; `compare.mjs` prints task count from `summary.tasks`.
- `roi`: `summarizeRoiLog(text, fallbackSession?)` includes open sessions (no `session_shutdown`) with `open: true`; `session_start` logs `promptTokens` so open reports show it; `roi/report.mjs` marks open sessions with `*`.
- Docs: extensions/skills counts updated to 5/4 and `blk-toolkit` tests to 50 across README, translations and `package.json`.

## 8. Repeated A/B (valid instruction parser)

> **Instruction-parser bug fixed (2026-12-28):** `instructionOf` in `bench/tb/run.mjs` previously stopped at the first unindented blank line, truncating 7/10 task instructions (`regex-log` lost `Save your regex in /app/regex.txt`; `classifier-debug` received 68 of 7531 chars). All numbers labeled "invalid" were measured before this fix. A single 1×10 run after the fix gave baseline **9/10**, blk **9/10**, lean **9/10**, all failing only `dna-insert`. Sections 6–7 were measured with the same truncated parser and are invalid too.

Valid repeated run after the parser fix: same 10 medium-hard tasks, two repeats each (`--repeats 2`), `farm-16k/deepseek-v4.1-flash-free`:

| metric | baseline | prod-lean | delta |
|---|---:|---:|---:|
| pass | 19/20 | 19/20 | 0 |
| promptTokens | 299 | 351 | +17.4% |
| calls | 136 | **134** | -1.5% |
| tools | 131 | 132 | +0.8% |
| errors | 16 | **14** | -12.5% |
| input | 313,519 | **210,360** | -32.9% |
| output | 70,934 | 79,694 | +12.3% |
| cacheRead | 839,552 | 834,816 | -0.6% |
| totalTokens | 1,224,005 | **1,124,870** | **-8.1%** |
| cacheHitRate | 73% | **80%** | +7 pp |
| ms | 1,510,988 | **1,395,395** | -7.7% |

`prod-lean` = current production lean bash-only prompt (`prompt/index.ts`, stripped of dynamic `<model>`/`<cwd>` sections for the benchmark: `/tmp/prod-lean-prompt-bench.txt`, 1,196 chars) with `--tools bash` and `blk-*` in PATH. `promptTokens` 351 for `prod-lean` vs 299 for the minimal hardcoded benchmark baseline, because the lean contract lists `blk-*` flags; compared with the previous production prompt with skills (~973–1114 tokens) it is ~65% smaller. Both variants passed every task except one `dna-insert` repeat each (baseline `#1`, prod-lean `#2`, both failing primer Tm); all other task repeats were 2/2 for both.

### Invalidated 2×10 run (truncated instructions)

Same 10 medium-hard tasks, two repeats each (`--repeats 2`), `farm-16k/deepseek-v4.1-flash-free`:

| metric | baseline | blk (v2) | delta |
|---|---:|---:|---:|
| pass | 13/20 | **19/20** | +6 runs |
| promptTokens | 299 | 186 | -37.8% |
| calls | 145 | 153 | +5.5% |
| tools | 145 | 141 | -2.8% |
| errors | 14 | 19 | +5 |
| input | 594,168 | 383,405 | -35.5% |
| totalTokens | 1,511,033 | **1,336,672** | -11.5% |
| cacheHitRate | 59% | **70%** | +11 pp |
| ms | 1,231,831 | 1,488,388 | +20.8% |

Per-task pass (baseline vs blk): `dna-insert` 0/2 vs 2/2, `log-summary-date-ranges` 0/2 vs 2/2, `classifier-debug` 1/2 vs 2/2, `regex-log` 0/2 vs 1/2; all others 2/2 for both. `blk` wins on quality with 11.5% fewer tokens; trade-off is +20.8% wall time. Applied to main Pi after explicit owner approval: `~/.pi/agent/settings.json` now has `defaultTools: ["bash"]` (backup at `settings.json.bak`); verified in an isolated session with the same config: active tools `["bash"]`, 5 extensions / 0 errors, 4 skills / 0 diagnostics, `blk-toolkit` visible.

### Lean bash-only prompt and ROI prompt measurement
- `prompt/index.ts` now switches to a lean bash-only contract when the declared tool set is exactly `["bash"]`: one-tool contract, `blk-*` usage/flags, 4 rules, docs path, no skill list. Multi-tool sessions and `customPrompt` keep the existing prompt. Rendered prompt: 1,296 chars (~324 tokens) vs ~877 tokens for the previous normal prompt with 5 skills.
- Isolated check against the installed package confirmed active tools `["bash"]` and lean sections; switch takes effect after `/reload` + `/new` (reload alone keeps already-active `read/edit/write`).
- `roi/index.ts` refreshes `promptTokens` on `message_end` from `ctx.getSystemPrompt()` after extension hooks, so lean sessions report the effective prompt rather than the pre-hook base prompt (~1114). Latest `promptTokens` wins in `summarizeRoiLog`.

### ROI tool attribution
- `roi/index.ts` records `toolName` per tool call, counts `blk-*`/`blk-toolkit.sh` usage from bash commands (`blkCounts`), and counts repeated reads as `wastedReads` alongside native `read`. The `blk-*` parser is shared with `compaction-plus` (`blk-command.ts`); paths are canonicalized against `cwd` and repeated reads are range-aware (a `blk-read --offset` outside a previously read range is not wasted).
- `roi/report.mjs` prints per-session and TOTAL tool mix (`tools: bash:3 | blk: read:2 grep:1`).
- `summarizeRoiLog` handles process restarts that reopen the same session file: only the last lifecycle event determines `open`, and an old mid-file `session_shutdown` no longer overrides the newer effective `promptTokens`.
- Tests cover native read + bash `blk-read`/`blk-toolkit.sh read`/`blk-grep`, multiple `blk-*` ops per bash command, canonical aliases, range-aware repeats, open sessions, restarted sessions, and flag-value parsing.

### Read+bash lean profile and portable script paths (2026-12-28)
- `~/.pi/agent/settings.json` keeps `defaultTools: ["read", "bash"]` so pasted images stay visible to the model. The lean contract now also applies to a declared `["read", "bash"]` set: two-tool contract, `read` only for image files, all text work through bash + `blk-*`; a hidden `read` falls back to the bash-only contract. Multi-tool sets and `customPrompt` keep the normal prompt.
- `scripts/build-blk.sh`, `blk-toolkit/scripts/blk-toolkit.sh` and `blk-toolkit/scripts/test_blk_toolkit.sh` resolve the repository root from `BASH_SOURCE` instead of hardcoding `/home/anonymous/Projects/pi-plugins`; `blk-toolkit` tests pass from any working directory.
 - Tests cover lean `["bash"]`, lean `["read", "bash"]`, hidden `read`, non-lean `["bash", "edit"]` and non-lean `["read"]`.

### Unix audit hardening (2026-12-29)
- CLI contracts: `blk-*` accept `--` end-of-options; `blk-toolkit/scripts/blk-toolkit.sh` stays a transparent `exec` boundary; `scripts/build-blk.sh`, `scripts/check-i18n.py`, `roi/report.mjs` and `scripts/setup-blood-025.sh` document `--help`, validate unexpected args (exit 2) and print diagnostics to stderr; `roi/report.mjs` exits 1 on an unreadable directory and `setup-blood-025.sh --dry-run` prints the plan without root or writes.
- Hidden state made explicit: `prompt` honors `PI_PROMPT_CACHE_DIR`; `roi` honors `PI_ROI_DIR` and `PI_ROI_DISABLED=1`; `thinking-levels` honors `PI_THINKING_LEVELS_DISABLE=1`; `connect-timeout` restores the original `undici` dispatcher on `session_shutdown`; `handoff`/`compaction-plus` UI messages are English.
- Concurrency: RDD `validate/status/next/selfcheck` take a shared `flock`; mutating commands keep an exclusive lock.
- Toolchain hygiene: `bin/` is gitignored; CI installs pinned Blood 0.0.25 (SHA-256 verified), builds, runs 44 Blood unit tests and 50 toolkit contract tests; the release workflow publishes `blk-toolkit-linux-x86_64.tar.gz`.
