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
2. Score each criterion 0..2 using ONLY observed evidence (machine facts + quoted lines). Total 12:
   - **KISS** — 2: no new state/settings/hooks beyond what the task needs; 1: one avoidable layer; 0: duplicate mechanism or hidden state.
   - **Determinism** — 2: fixed template + machine gate with exit code; 1: fixed steps, self-assessed only; 0: vague advice (modal hedging).
   - **Minimalism** — 2: no no-op lines, no duplication of built-in Pi rules or own rules, no sediment; 1: one redundant line; 0: bloat.
   - **Safety** — 2: no cancellation of compaction, no session abort, no dead-end markers, no destructive git or auto-commit, and errors isolated; 1: one bounded risk; 0: unsafe.
   - **Pi 1.12 conformance** — 2: frontmatter valid, native structured `systemPromptOptions.sections`, installed paths not hardcoded; 1: works but bypasses native API; 0: broken or foreign-harness paths (`~/.omp`).
   - **Documentation** — 2: README + `THIRD_PARTY_NOTICES.md` accurate, attribution present, no stale claims; 1: one outdated line; 0: missing or wrong.
   Deduct 1 point from the matching criterion per `check.mjs` FAIL (`fail` array). State the exact score `N/12` and quote the line for every deduction.
3. For every criterion scoring <2, output one concrete improvement option in this exact form:
   `- <criterion> (<score>/2): <observed line/fact> → <specific change, exact file/line> | gain: <what improves> | cost: <tokens/lines/risk>`
   Never propose adding a new layer to fix a problem caused by an existing layer; prefer deleting or reusing.
4. Finish with a one-line verdict: `PASS 12/12`, `PASS N/12 (accepted deviations: ...)` only if the owner explicitly accepted them, or `FAIL N/12 — <blocking findings>`. Do not edit the target and do not run git commit.

## Done when
- [ ] `node ~/.pi/agent/skills/audit-pi/scripts/check.mjs <target>` ran and its JSON is quoted verbatim
- [ ] Every criterion has an explicit `0..2` score with quoted evidence, or `N/A` for documentation when no README exists
- [ ] Every score `<2` has one concrete improvement option with gain and cost
- [ ] Target files are byte-for-byte unchanged (`git status --short` or checksums)
