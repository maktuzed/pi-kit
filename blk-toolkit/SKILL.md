---
name: blk-toolkit
description: "Use when inspecting, searching or verifying files with the Blood-built blk-* utilities (blk-read, blk-edit, blk-write, blk-find, blk-grep). Provides deterministic bash commands with explicit exit codes."
---
# blk-toolkit

Run `scripts/blk-toolkit.sh` with absolute paths. It is a transparent `exec` dispatcher: stdout is data, stderr is diagnostics (including the `blk-read` truncation notice), and each binary's exit code is preserved. Every command supports `--help` and `--` to end option parsing; `blk-read -` reads stdin. Exit: `0` ok (`grep` found), `1` runtime/IO failure or `grep` no matches, `2` bad args / missing target / old text not found or not unique (and all `grep` errors). Commands (`help` prints the full contract): `read <path|-> [--offset N] [--limit N] [--max-bytes N] [--json]`, `edit <path> --old <text> --new <text> [--dry-run] [--json]`, `write <path>` (stdin), `find <glob> [root]` (sorted), `grep <pattern> [root] [-i] [-l] [-n] [--json] [--max-count N] [--hidden]` (sorted paths). Report observed stdout, stderr and exit code; never duplicate tool schemas in prose.
