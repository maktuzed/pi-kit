# AGENTS.md

Always-on context for this repository. Keep it short; details belong in `TZ.md` and `DIRECTION.md`.

## Goal

Build a minimal Pi harness: **one tool (`bash`) + our own small CLI/MCP utilities and script-driven skills, written in [Blood](https://github.com/anomalyco/blood)**. A short prompt; the model works through tested utilities with a plain-text contract.

## Rules

- **Language for new utilities: Blood.** Use `blood-0.0.25` for this project (system `blood` stays 0.0.23 for other software). `blood-0.0.25 test` in the inner loop; `blood-0.0.25 check` + `blood-0.0.25 lint` as the finish gate; `blood-0.0.25 build` -> `bin/blk-*`. Read `blood/SKILL.md` (snapshot of upstream `skills/blood`) before writing `.blood` code (pre-alpha, no back-compat before 1.0).
- **Unix contract:** one utility does one thing; stdin/stdout plain text; explicit exit codes; no hidden state; composable in bash.
- **Don't duplicate what the model already sees** in tool schemas / request (e.g. tool names in `<tools>`).
- **Measure before changing production behavior.** Use `bench/` (10 deterministic tasks) or `bench/tb/` (Terminal-Bench Docker). Apply prompt/model-facing changes only on explicit approval.
- **Respect `customPrompt`, no `forceSystemPrompt`, no `cancel: true`, no `ctx.abort()`.**
- Keep existing extensions stateless and derived from the session log.

## Verification

```bash
npm test
python3 scripts/check-i18n.py
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
./scripts/build-blk.sh              # BLOOD=/path/to/blood-0.0.25 override; bin/ is gitignored
bash blk-toolkit/scripts/test_blk_toolkit.sh
```

`bin/` is not tracked; CI builds Blood 0.0.25 and runs the Blood + toolkit tests. Keep `--help`, stderr diagnostics and exit codes explicit for every script/CLI.
