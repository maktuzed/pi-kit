---
name: pi-impact
description: "Manual-only impact review of a Pi skill or extension - negative side effects, net utility, expected benchmark effect and trigger precision, with observed evidence separated from prediction."
disable-model-invocation: true
---
# pi-impact — does this Pi skill or extension help the model, and at what cost?

Structural conformance is checked by `/skill:audit-pi`. This skill evaluates **impact on the model and the session**: usefulness, harm, and whether the claimed benefit is observed or only predicted. Never edit the target. Never claim a metric was measured unless a before/after run exists in this conversation or in a cited file.

## Inputs
- Target path from `/skill:pi-impact <path>`: a Pi skill directory (`SKILL.md`) or extension directory (`index.ts`).
- Context to inspect: target files in full, active system prompt sections (`~/.pi/agent/extensions/prompt/index.ts` + `~/.pi/agent/skills/`), and `~/.pi/agent/settings.json` for conflicts with other extensions/packages.

## Steps
1. Read the target in full and list the active rules/skills/extensions it coexists with. Record exact quoted lines for every claim.
2. Score four axes, each strictly 0, 50 or 100, from observed evidence only:
   - **Net utility** — 100: solves a confirmed pain with 1-2 concrete behavior deltas vs the same setup without the target; 50: plausible benefit, no observed delta; 0: no-op (duplicates active `<rules>`/built-in Pi rules, or solves a problem that does not occur).
   - **Negative side effects** — 100: none observed plus explicit safeguards (opt-out, error isolation, prompt-budget cap); 50: one bounded risk with a known workaround; 0: regression, conflict with another extension, prompt bloat on every turn, or session/compaction interference.
   - **Benchmark impact** — 100: before/after comparison on >=2 real tasks with named metrics (resolve rate, turns, tokens, repeated reads, repeated failures); 50: directional prediction naming the metric and the tradeoff, explicitly marked as unmeasured; 0: claim of "improves everything" or a hidden degradation of another metric.
   - **Trigger precision** — 100: fires exactly in the intended tasks and stays silent elsewhere (verified against `description` / hook conditions); 50: one likely false or missed trigger; 0: constant noise every session or never fires.
   State all four scores, their sum `N/400`, and the rounded mean `M/100`.
3. Output these four required blocks, concise and evidence-bound:
   - **Behavior delta:** `<without target> ... ; <with target> ...`, citing the exact line that causes the change.
   - **Negative side effects:** list with cost (tokens/turn, false triggers, conflicts, risk to data/session), or `none observed; untested: <what>`.
   - **Metric table:** `metric -> expected sign -> observation | prediction`, including at least one metric that could get worse.
   - **How to confirm:** 2-3 concrete before/after scenarios or commands.
4. Finish with one verdict line: `POSITIVE (N/100)`, `MIXED (N/100)`, `NEUTRAL / NO-OP (N/100)` or `NEGATIVE (N/100)`, followed by `observed: ... | predicted: ...`.

## Done when
- [ ] Target read in full and conflicting active extensions/skills inspected
- [ ] Every axis has 0 | 50 | 100 with quoted evidence; sum `N/400` and mean `M/100` stated
- [ ] All four blocks from Step 3 are present, with at least one potentially worsening metric
- [ ] The final line separates observed facts from predictions
- [ ] Target files are byte-for-byte unchanged
