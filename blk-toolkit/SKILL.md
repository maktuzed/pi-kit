---
name: blk-toolkit
description: "Use when inspecting, searching or verifying files with the Blood-built blk-* utilities (blk-read, blk-edit, blk-write, blk-find, blk-grep). Provides deterministic bash commands with explicit exit codes."
---
# blk-toolkit

Run `scripts/blk-toolkit.sh` with absolute paths. Exit: `0` ok (`grep` found), `1` no matches / IO error, `2` bad args / missing target / ambiguous edit. Commands: `read <path> [--offset N] [--limit N] [--max-bytes N] [--grep PAT] [--tail N] [--json]`, `edit <path> --old <text> --new <text>`, `write <path>` (stdin), `find <glob> [root]`, `grep <pattern> [root] [-i] [-l] [-n] [-C N] [-A N] [-B N] [--count] [--json] [--max-count N] [--hidden]`. Report observed stdout and exit code; never duplicate tool schemas in prose.
