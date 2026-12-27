# Benchmark

Deterministic A/B harness for comparing Pi configurations: system prompt, skills, extensions, model.

Runs fixed tasks in fresh `AgentSession` instances with real Pi tools and a real provider; records LLM calls, tool calls, errors, cache hit rate, tokens and wall time.

```bash
node bench/run.mjs --variant baseline --repeats 3 --out /tmp/a.json
node bench/run.mjs --variant omp-lite --repeats 3 --out /tmp/b.json
node bench/compare.mjs /tmp/a.json /tmp/b.json
```

Variants: `baseline` (current production prompt), `omp-lite`, `file:<path>` (exact system prompt text).

Default provider: `farm-16k/deepseek-v4.1-flash-free` (`BENCH_MODEL`, `BENCH_PROVIDER`, `BENCH_BASE_URL` override). Reads `~/.pi/agent/models.json` for provider auth.

Tasks live in `bench/tasks.mjs` with deterministic checks; each run starts from a clean workspace. Use `--repeats 3+` — single runs on small models are noisy.
