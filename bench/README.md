# Benchmark

Deterministic A/B harness for comparing Pi configurations: system prompt, skills, extensions, model.

Runs 10 behavioral tasks in fresh `AgentSession` instances with real Pi tools and a real provider. Checks execute the resulting code via `bench/probes/` (not regexes), so any correct implementation passes. Records LLM calls, tool calls, errors, cache hit rate, tokens and wall time.

```bash
node bench/run.mjs --variant baseline --repeats 3 --out /tmp/a.json
node bench/run.mjs --variant file:/tmp/my-system-prompt.txt --repeats 3 --out /tmp/b.json
node bench/compare.mjs /tmp/a.json /tmp/b.json
```

Variants: `baseline` (current production prompt), `file:<path>` (exact system prompt text).

Default provider: `farm-16k/deepseek-v4.1-flash-free` (`BENCH_MODEL`, `BENCH_PROVIDER`, `BENCH_BASE_URL` override). Reads `~/.pi/agent/models.json` for provider auth.

Tasks in `bench/tasks.mjs`:
1. `refactor-multi-file` — find root cause across two files, fix without touching the check script.
2. `debug-from-log` — diagnose a runtime error log and fix the invalid URL construction.
3. `multi-file-feature` — add an exported function with an empty-array contract and wire it into another file.
4. `explore-and-answer` — explore `src/` and report all exported numeric constants as JSON.
5. `fix-failing-test` — run a failing test, fix the implementation without editing the test.
6. `json-validator` — extend field validation with integer/email rules and sorted error output.
7. `env-config` — fix defaults and boolean/number parsing in an environment config loader.
8. `memo-fib` — replace exponential recursion with memoization/iteration under a timing constraint.
9. `dedupe-sort` — deduplicate and numerically sort an array.
10. `api-migration` — extend a function signature with a backwards-compatible fallback parameter.

Use `--repeats 3+`: single runs on small models are noisy.
