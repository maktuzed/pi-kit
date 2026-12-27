# Benchmark

Deterministic A/B harness for comparing Pi configurations: system prompt, skills, extensions, model.

Runs 5 behavioral tasks in fresh `AgentSession` instances with real Pi tools and a real provider. Checks execute the resulting code (not regexes), so any correct implementation passes. Records LLM calls, tool calls, errors, cache hit rate, tokens and wall time.

```bash
node bench/run.mjs --variant baseline --repeats 3 --out /tmp/a.json
node bench/run.mjs --variant omp-lite --repeats 3 --out /tmp/b.json
node bench/compare.mjs /tmp/a.json /tmp/b.json
```

Variants: `baseline` (current production prompt), `omp-lite`, `file:<path>` (exact system prompt text).

Default provider: `farm-16k/deepseek-v4.1-flash-free` (`BENCH_MODEL`, `BENCH_PROVIDER`, `BENCH_BASE_URL` override). Reads `~/.pi/agent/models.json` for provider auth.

Tasks in `bench/tasks.mjs`:
- `refactor-multi-file` — find root cause across two files, fix without touching the check script.
- `debug-from-log` — diagnose a runtime error log and fix the invalid URL construction.
- `multi-file-feature` — add an exported function with an empty-array contract and wire it into another file.
- `explore-and-answer` — explore `src/` and report all exported numeric constants as JSON.
- `fix-failing-test` — run a failing test, fix the implementation without editing the test.

Use `--repeats 3+`: single runs on small models are noisy.
