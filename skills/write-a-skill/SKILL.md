---
name: write-a-skill
description: Use when creating, improving or auditing a Pi skill.
disable-model-invocation: true
---
# write-a-skill

## HARD GATE
1. Confirm the real pain: what failed or repeated without this skill. No skill "just in case".
2. Read live `docs/skills.md` (path from the `pi` skill) and the sources of any API used. Never invent from memory.
3. Check `~/.pi/agent/skills/`, `~/.agents/skills/`, installed package skill directories, and `<repo>/.pi/skills/` first — improve rather than duplicate.
4. Verify every path and command in the installed Pi. Never copy `~/.omp`, `manage_skill` or `skill://`.

## Class
- **Tool** (checks, validation, generation, migration, audit): >=90% of lines in `scripts/` + `SKILL.md` are tested scripts with exit codes; `SKILL.md` is a <=10% controller (when to run, output format, exit contract). References go in `references/*.md`.
- **Recipe** (judgment, style, process — e.g. `ponytail`, `reflect`): 0% scripts, <=150 lines, trigger-first, no duplication of `<rules>`.

## Steps
1. **Scout scripts** first: read-only, JSON to stdout, `set -uo pipefail` (never `-e`); degraded input must not pass silently.
2. **Action scripts**: `--dry-run`, backup -> mutate -> verify -> rollback, never auto-restart services.
3. **Write `SKILL.md`**: trigger-first `description`; one authoritative place per rule; absolute script paths; explicit exception tags; delete no-op lines; echo the load-bearing rule at both ends.
4. **Verify live**: `getSkills()` shows 0 diagnostics, `disable-model-invocation` matches intent, and `/skill:<name>` is available. Finish on an observed artifact: `exit 0` from the validator, or a concrete diff/decision/risk.
