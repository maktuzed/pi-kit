# Terminal-Bench Docker mode

Real Terminal-Bench tasks running Pi inside the task's own Docker environment, verified with the upstream `run-tests.sh` (pytest).

## Setup (once)

```bash
curl -sL https://codeload.github.com/laude-institute/terminal-bench/tar.gz/refs/heads/main -o /tmp/terminal-bench.tar.gz
node bench/tb/sync.mjs /tmp/terminal-bench.tar.gz
```

`data/` is gitignored — it is extracted from the upstream tarball on demand. `tasks.txt` pins the subset currently known to build and pass in this environment.

## Run

```bash
node bench/tb/run.mjs --variant baseline --out /tmp/tb-a.json
node bench/tb/run.mjs --variant file:/tmp/my-system-prompt.txt --out /tmp/tb-b.json
node bench/compare.mjs /tmp/tb-a.json /tmp/tb-b.json

# Exact prompt file with bash-only tools, blk-* PATH, and raw Pi JSONL logs.
node bench/tb/run.mjs --variant prod --prompt-file /tmp/prompt.txt --bash-only --log-dir /tmp/pi-logs --out /tmp/tb-c.json

# Survive aborts: results are saved after every task, and --resume skips completed runs.
node bench/tb/run.mjs --variant blk --out /tmp/tb-v.json --resume

# Average out single-run noise across repeats (e.g. 2x10 tasks = 20 rows).
node bench/tb/run.mjs --variant blk --repeats 2 --out /tmp/tb-v2.json
```

Variants: `baseline`, `blk` (bash-only + `blk-*` from `bin/`), `file:<path>`; `--prompt-file <path>` overrides any variant's prompt, `--bash-only` sets `--tools bash` + `blk-*` PATH, and `--log-dir <dir>` saves each run's raw Pi JSONL. Uses `pi -p --mode json` with the provider from `~/.pi/agent/models.json` (`BENCH_MODEL` overrides). Metrics are parsed from Pi's JSON event stream; pass/fail comes from the upstream pytest script.

Requires Docker and a local `$PI_CODING_AGENT` store (`BENCH_PI_BIN` overrides the Pi CLI path).
