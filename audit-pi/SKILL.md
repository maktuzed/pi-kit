---
name: audit-pi
description: Manual-only strict audit of a Pi skill or extension against KISS, determinism, minimalism, safety, Pi 1.12 conformance and docs; produces a scored verdict plus concrete improvement options without editing the target.
disable-model-invocation: true
---
# audit-pi — strict audit of a Pi skill or extension

Never edit the target. Produce facts first, then a score, then concrete improvement options. Do not soften findings.

## Inputs
- Target path from invocation arguments (`/skill:audit-pi <path>`): a directory with `SKILL.md` (skill) or `index.ts` (extension), optionally a package root with both.
- Reference criteria: `~/.pi/agent/skills/write-a-skill/SKILL.md` (Craft), `~/.pi/agent/skills/ponytail/SKILL.md` (minimal complete change), `~/.pi/agent/skills/rdd/SKILL.md` (deterministic core, no premature completion), and the active `RULES` in `~/.pi/agent/extensions/prompt/index.ts`.

## Steps
1. Run `node ~/.pi/agent/skills/audit-pi/scripts/check.mjs <target>` first and record its exact JSON output. No prose before the machine facts. If the target is a skill, also read `SKILL.md` in full; if an extension, read `index.ts` and its README in full. Never judge from the filename or description alone.
2. Score each criterion 0..100 using ONLY observed evidence (machine facts + quoted lines). Allowed values are exactly 0, 50, 100 — no intermediate numbers, so repeated audits of the same target agree:
   - **KISS** — 100: no new state/settings/hooks beyond what the task needs; 50: one avoidable layer; 0: duplicate mechanism or hidden state.
   - **Determinism** — 100: fixed template + machine gate with exit code; 50: fixed steps, self-assessed only; 0: vague advice (modal hedging).
   - **Minimalism** — 100: no no-op lines, no duplication of built-in Pi rules or own rules, no sediment; 50: one redundant line; 0: bloat.
   - **Safety** — 100: no cancellation of compaction, no session abort, no dead-end markers, no destructive git or auto-commit, and errors isolated; 50: one bounded risk; 0: unsafe.
   - **Pi 1.12 conformance** — 100: frontmatter valid, native structured `systemPromptOptions.sections`, installed paths not hardcoded; 50: works but bypasses native API; 0: broken or foreign-harness paths (`~/.omp`).
   - **Documentation** — 100: README + `THIRD_PARTY_NOTICES.md` accurate, attribution present, no stale claims; 50: one outdated line or missing local notice/README for a copied skill; 0: missing or wrong.
   - **Prompt budget** — 100: manual-only (0 tokens in `<skills>`) or visible description <=80 tokens; 50: 81..200 tokens; 0: >200 tokens (`descriptionTokens` in JSON; N/A for extensions with no description).
   - **Installability** — 100: `install.loaded: true`, `extErrors: 0`, `skillDiagnostics: 0`; 50: loads with one hardcoded path or external CLI; 0: does not load or has errors.
   - **Testability** — 100: a machine gate (`scripts/check.mjs`) or >=2 passing tests; 50: exactly one passing test command and no gate; 0: no executable checks (`testability` in JSON).
   - **Idempotency** — 100: `idempotent: true` and `fail: []`; 50: `idempotent: true` with one FAIL; 0: non-deterministic output.
   - **Attribution / license** — 100: borrowed work has attribution + full license text nearby (`licenseNotice: true`); 50: attribution without full license text locally; 0: borrowed without attribution (N/A if original).
   Cap the matching criterion at 50 per `check.mjs` FAIL (`fail` array), and at 0 for two or more FAILs in the same criterion. State all eleven scores, their sum `N/1100`, and the rounded mean `M/100` (e.g. `800/1100 -> 73/100`), quoting the line for every deduction.
3. For every criterion scoring <100, output one concrete improvement option in this exact form:
   `- <criterion> (<score>/100): <observed line/fact> → <specific change, exact file/line> | gain: <what improves> | cost: <tokens/lines/risk>`
   Never propose adding a new layer to fix a problem caused by an existing layer; prefer deleting or reusing.
4. Finish with a one-line verdict: `PASS 100/100`, `PASS N/100 (accepted deviations: ...)` for 90..99 only if the owner explicitly accepted them, or `FAIL N/100 — <blocking findings>` for <90. Do not edit the target and do not run git commit.

## Done when
- [ ] `node ~/.pi/agent/skills/audit-pi/scripts/check.mjs <target>` ran and its JSON is quoted verbatim
- [ ] Every criterion has an explicit `0 | 50 | 100` score with quoted evidence, or `N/A` for documentation when no README exists (exclude N/A criteria from the mean)
- [ ] Sum `N/600` and mean `M/100` are stated
- [ ] Every score `<100` has one concrete improvement option with gain and cost
- [ ] Target files are byte-for-byte unchanged (`git status --short` or checksums)
