#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# blk-toolkit — transparent dispatcher for Blood-built blk-* utilities.
# Dispatches via exec and preserves each binary's stdout/stderr and exit status.
set -uo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
BIN="$ROOT/bin"
cmd="${1:-}"

case "$cmd" in
  help|--help|-h)
    printf '%s\n' \
      'blk-toolkit: transparent dispatcher for Blood-built blk-* utilities' \
      'read <path|-> [--offset N] [--limit N] [--max-bytes N] [--json] (default 16 KiB; notice on stderr)' \
      'edit <path> --old <text> --new <text> [--dry-run] [--json]     (exit 2: not found / not unique)' \
      'write <path> [--dry-run] [--json] [--backup]                  (stdin -> file)' \
      'find <glob> [root] [--type f|d] [--max-depth N] [--hidden]    (sorted output)' \
      'grep <pattern> [root] [-i] [-l] [-n] [--json] [--max-count N] [--hidden]' \
      'exit: 0 ok; 1 grep no-match or runtime/IO failure; 2 bad args / missing or ambiguous target (all grep errors)' \
      'all paths support ~ expansion and --; every command supports --help; report stdout, stderr and exit code'
    exit 0
    ;;
  read|edit|write|find|grep) ;;
  *) printf 'blk-toolkit: usage: blk-toolkit.sh {help|read|edit|write|find|grep} ...\n' >&2; exit 2 ;;
esac

shift
tool="$BIN/blk-$cmd"
if [[ ! -x "$tool" ]]; then
  printf 'blk-toolkit: missing binary %s (run scripts/build-blk.sh)\n' "$tool" >&2
  exit 1
fi

exec "$tool" "$@"
