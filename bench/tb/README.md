# Terminal-Bench runner

Runs Terminal-Bench tasks in Docker against a fresh Pi session and records JSON metrics.

## Usage

```bash
# One task, baseline prompt/tools.
node bench/tb/run.mjs --task regex-log --out /tmp/tb.json

# Run one task with resume.
node bench/tb/run.mjs --task regex-log --out /tmp/tb.json --resume

# Exact prompt file and raw Pi JSONL logs.
node bench/tb/run.mjs --variant file:/tmp/prompt.txt --log-dir /tmp/tb-logs

# Average out single-run noise across repeats (e.g. 2x10 tasks = 20 rows).
node bench/tb/run.mjs --variant baseline --repeats 2 --out /tmp/tb-v2.json
```

Variants: `baseline`, `file:<path>`; `--prompt-file <path>` overrides the prompt, `--bash-only` sets `--tools bash`, and `--log-dir <dir>` saves each run's raw Pi JSONL. Uses `pi -p --mode json` with the provider from `~/.pi/agent/models.json` (`BENCH_MODEL` overrides). Metrics are parsed from Pi's JSON event stream; pass/fail comes from the upstream pytest script.

Requires Docker and a local `$PI_CODING_AGENT` store (`BENCH_PI_BIN` overrides the Pi CLI path).
