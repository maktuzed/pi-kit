# TZ.md — Technical Specification

<p align="center">🌐 <b>In 50 languages</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a> <a href="../hi/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="hi" title="हिन्दी"/></a> <a href="../bn/README.md"><img src="https://flagcdn.com/w80/bd.png" width="42" alt="bn" title="বাংলা"/></a> <a href="../ar/README.md"><img src="https://flagcdn.com/w80/sa.png" width="42" alt="ar" title="العربية"/></a> <a href="../id/README.md"><img src="https://flagcdn.com/w80/id.png" width="42" alt="id" title="Bahasa Indonesia"/></a> <a href="../ur/README.md"><img src="https://flagcdn.com/w80/pk.png" width="42" alt="ur" title="اردو"/></a> <a href="../vi/README.md"><img src="https://flagcdn.com/w80/vn.png" width="42" alt="vi" title="Tiếng Việt"/></a> <a href="../fa/README.md"><img src="https://flagcdn.com/w80/ir.png" width="42" alt="fa" title="فارسی"/></a> <a href="../sw/README.md"><img src="https://flagcdn.com/w80/ke.png" width="42" alt="sw" title="Kiswahili"/></a> <a href="../mr/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="mr" title="मराठी"/></a> <a href="../te/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="te" title="తెలుగు"/></a> <a href="../ta/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="ta" title="தமிழ்"/></a> <a href="../pa/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="pa" title="ਪੰਜਾਬੀ"/></a> <a href="../gu/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="gu" title="ગુજરાતી"/></a> <a href="../th/README.md"><img src="https://flagcdn.com/w80/th.png" width="42" alt="th" title="ไทย"/></a> <a href="../fil/README.md"><img src="https://flagcdn.com/w80/ph.png" width="42" alt="fil" title="Filipino"/></a> <a href="../ms/README.md"><img src="https://flagcdn.com/w80/my.png" width="42" alt="ms" title="Bahasa Melayu"/></a> <a href="../pl/README.md"><img src="https://flagcdn.com/w80/pl.png" width="42" alt="pl" title="Polski"/></a> <a href="../nl/README.md"><img src="https://flagcdn.com/w80/nl.png" width="42" alt="nl" title="Nederlands"/></a> <a href="../it/README.md"><img src="https://flagcdn.com/w80/it.png" width="42" alt="it" title="Italiano"/></a> <a href="../sv/README.md"><img src="https://flagcdn.com/w80/se.png" width="42" alt="sv" title="Svenska"/></a> <a href="../no/README.md"><img src="https://flagcdn.com/w80/no.png" width="42" alt="no" title="Norsk"/></a> <a href="../da/README.md"><img src="https://flagcdn.com/w80/dk.png" width="42" alt="da" title="Dansk"/></a> <a href="../fi/README.md"><img src="https://flagcdn.com/w80/fi.png" width="42" alt="fi" title="Suomi"/></a> <a href="../cs/README.md"><img src="https://flagcdn.com/w80/cz.png" width="42" alt="cs" title="Čeština"/></a> <a href="../sk/README.md"><img src="https://flagcdn.com/w80/sk.png" width="42" alt="sk" title="Slovenčina"/></a> <a href="../hu/README.md"><img src="https://flagcdn.com/w80/hu.png" width="42" alt="hu" title="Magyar"/></a> <a href="../ro/README.md"><img src="https://flagcdn.com/w80/ro.png" width="42" alt="ro" title="Română"/></a> <a href="../bg/README.md"><img src="https://flagcdn.com/w80/bg.png" width="42" alt="bg" title="Български"/></a> <a href="../el/README.md"><img src="https://flagcdn.com/w80/gr.png" width="42" alt="el" title="Ελληνικά"/></a> <a href="../he/README.md"><img src="https://flagcdn.com/w80/il.png" width="42" alt="he" title="עברית"/></a> <a href="../am/README.md"><img src="https://flagcdn.com/w80/et.png" width="42" alt="am" title="አማርኛ"/></a> <a href="../ha/README.md"><img src="https://flagcdn.com/w80/ng.png" width="42" alt="ha" title="Hausa"/></a> <a href="../yo/README.md"><img src="https://flagcdn.com/w80/ng.png" width="42" alt="yo" title="Yorùbá"/></a> <a href="../zu/README.md"><img src="https://flagcdn.com/w80/za.png" width="42" alt="zu" title="isiZulu"/></a> <a href="../af/README.md"><img src="https://flagcdn.com/w80/za.png" width="42" alt="af" title="Afrikaans"/></a> <a href="../ca/README.md"><img src="https://flagcdn.com/w80/ad.png" width="42" alt="ca" title="Català"/></a> <a href="../sr/README.md"><img src="https://flagcdn.com/w80/rs.png" width="42" alt="sr" title="Српски"/></a> <a href="../hr/README.md"><img src="https://flagcdn.com/w80/hr.png" width="42" alt="hr" title="Hrvatski"/></a> <a href="../kn/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="kn" title="ಕನ್ನಡ"/></a> <a href="../my/README.md"><img src="https://flagcdn.com/w80/mm.png" width="42" alt="my" title="မြန်မာဘာသာ"/></a>
</p>

[README](README.md) · [TZ](TZ.md) · [AGENTS](AGENTS.md) · [DIRECTION](DIRECTION.md) · [compaction-plus](compaction-plus/README.md)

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
- plain-text stdin/stdout, structured output only when explicitly requested (`--json`);
- documented exit codes (0 = success, 2 = bad input, 1 = runtime failure);
- deterministic behavior — identical input yields identical output;
- no hidden state; all state is in files or the session log.

### FR-2 — Required utility set (phase 1)
Replacing built-in `read` / `edit` / `write` / search:
- `blk-read <path> [offset] [limit]` — read with explicit range and truncation note;
- `blk-edit <path> --old <text> --new <text>` — exact, unique replacement (exit 2 on ambiguity);
- `blk-write <path>` — create or overwrite from stdin;
- `blk-find` / `blk-grep` — thin, documented wrappers over `rg`/`find`.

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
  - Contract: `blk-read <path> [--offset N] [--limit N]`, stdout = text, exit 0 = ok, 2 = bad args / missing file, 1 = IO error.
  - `blood test` (5 tests), `blood check`, `blood lint` (0 findings), `blood build` all pass.
  - Verified in a **separate `pi -p --tools bash --no-extensions` session** (without touching the working session's tools).

- `blk-edit` — Blood 0.0.25 package `blk-edit/`, compiled binary `bin/blk-edit`.
  - Contract: `blk-edit <path> --old <text> --new <text>`, exact unique replacement; exit 0 = ok, 2 = bad args / missing file / old text not unique or missing, 1 = IO error.
  - `blood-0.0.25 test` (6 tests), `check`, `lint` (0 findings), `build` all pass.
  - Verified in a separate `pi -p --tools bash --no-extensions` session.

- `blk-write` — Blood 0.0.25 package `blk-write/`, compiled binary `bin/blk-write`.
  - Contract: `blk-write <path>` reads stdin verbatim and creates/overwrites the file; exit 0 = ok, 2 = bad args, 1 = IO / malformed UTF-8 error.
  - `blood-0.0.25 test` (4 tests), `check`, `lint` (0 findings), `build` all pass.
  - Verified in a separate `pi -p --tools bash --no-extensions` session.

- `blk-find` — Blood 0.0.25 package `blk-find/`, binary `bin/blk-find`.
  - Contract: `blk-find <glob> [root]` (`*`, `prefix*`, `*suffix`), recursive, skips hidden; exit 0 = ok, 2 = bad args / missing root, 1 = IO error.
  - `blood-0.0.25 test` (2 tests), `check`, `lint` (0 findings), `build` pass; verified in separate bash-only Pi.
- `blk-grep` — Blood 0.0.25 package `blk-grep/`, binary `bin/blk-grep`.
  - Contract: `blk-grep <pattern> [root]`, recursive literal substring search, `path:line:text`, skips hidden and non-UTF-8 files; exit 0 = matches, 1 = no matches, 2 = bad args / missing root.
  - `blood-0.0.25 test` (1 test with MemFs + Stdio.Capture), `check`, `lint` (0 findings), `build` pass; verified in separate bash-only Pi (bad-path found and fixed binary-file crash).

- `blk-toolkit` — tool skill dispatching all five `blk-*` binaries; `blk-toolkit/scripts/blk-toolkit.sh` + `blk-toolkit/scripts/test_blk_toolkit.sh` (17 planted bad-artifact tests, 94% script lines), `getSkills()` 0 diagnostics, verified in separate bash-only Pi.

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

- `--json` (`@derive(std.Json)`): `{"path","offset","total_lines","lines","truncated","full_output"}`.
- `--max-bytes N` (default 16 KiB) + Pi-compatible truncation notice `[Showing lines X-Y of N. Use --offset M to continue.]`.
- `~` expansion, directory / binary / bad-arg guards, exact trailing-newline handling.
- 11 Blood unit tests + 17 `blk-toolkit` bad-artifact tests; `check`, `lint` (0 findings), `build` pass; verified in separate bash-only Pi.

### Production upgrade of all five utilities (v2)

| Utility | Added |
|---|---|
| `blk-read` | `--json`, `--max-bytes` (16 KiB), Pi-compatible truncation notice, `~`, 11 tests |
| `blk-edit` | `--dry-run`, `--json`, exit 3 = not found / 4 = not unique, `~`, 11 tests |
| `blk-write` | `--dry-run`, `--json`, `--backup`, parent-dir guard, `~`, 5 tests |
| `blk-find` | `--type f\|d`, `--max-depth`, `--hidden`, `--sort`, `**`, 4 tests |
| `blk-grep` | `-i`, `-l`, `-n`, `--json`, `--max-count`, `--hidden`, 5 tests |

`blk-toolkit`: 25 planted bad-artifact tests (updated to v2 exit contract), 94% script lines, 0 diagnostics. All `blood-0.0.25 check`/`lint`/`test`/`build` pass with 0 lint findings; verified in separate bash-only Pi.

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

`blk-read` v3 (`--grep`, `--tail`) and `blk-grep` v3 (`-C/-A/-B`, `--count`) were tested on the same 10 medium-hard tasks: 6/10 pass, 597,150 tokens (-25% vs v2), 672,552 ms (-11.8%). Lower cost did not compensate for 10/10 -> 6/10 quality regression; both utilities were reverted to v2, `blk-toolkit` back to 25 tests.

### Measurement reliability
- `bench/tb/run.mjs`: saves JSON after every task, supports `--resume` and `--repeats N`; `compare.mjs` prints task count from `summary.tasks`.
- `roi`: `summarizeRoiLog(text, fallbackSession?)` includes open sessions (no `session_shutdown`) with `open: true`; `session_start` logs `promptTokens` so open reports show it; `roi/report.mjs` marks open sessions with `*`.
- Docs: extensions/skills counts updated to 5/4 and `blk-toolkit` tests to 26 across README, all translations, `package.json`.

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
