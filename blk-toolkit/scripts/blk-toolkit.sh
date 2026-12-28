#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# blk-toolkit — deterministic dispatcher for Blood-built blk-* utilities.
# Scout/action contract: validate before running, never auto-restart services,
# preserve the Blood binaries' exit codes (0 ok, 1 no matches / IO, 2 bad args).
set -uo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
BIN="$ROOT/bin"
cmd="${1:-}"
shift || true

case "$cmd" in
  help)
    printf '%s\n' \
      'blk-toolkit: deterministic dispatcher for Blood-built blk-* utilities' \
      'read <path> [--offset N] [--limit N] [--max-bytes N] [--json]   (default 16 KiB; truncation notice)' \
      'edit <path> --old <text> --new <text> [--dry-run] [--json]     (exit 3 not found, 4 not unique)' \
      'write <path> [--dry-run] [--json] [--backup]                  (stdin -> file)' \
      'find <glob> [root] [--type f|d] [--max-depth N] [--hidden] [--sort]' \
      'grep <pattern> [root] [-i] [-l] [-n] [--json] [--max-count N] [--hidden]' \
      'exit: 0 ok, 1 no matches / IO error, 2 bad args' \
      'all paths support ~ expansion; report stdout and exit code'
    exit 0
    ;;
  read|edit|write|find|grep) ;;
  *) printf 'blk-toolkit: usage: blk-toolkit.sh {help|read|edit|write|find|grep} ...\n' >&2; exit 2 ;;
esac

tool="$BIN/blk-$cmd"
if [[ ! -x "$tool" ]]; then
  printf 'blk-toolkit: missing binary %s (run scripts/build-blk.sh)\n' "$tool" >&2
  exit 1
fi

# Scout: validate required arguments before running any binary; degraded input never passes silently.
case "$cmd" in
  read)
    [[ $# -ge 1 ]] || { printf 'blk-toolkit: read needs <path>\n' >&2; exit 2; }
    [[ -f "$1" ]] || { printf 'blk-toolkit: no such file: %s\n' "$1" >&2; exit 2; }
    ;;
  edit)
    [[ $# -ge 5 ]] || { printf 'blk-toolkit: edit needs <path> --old <text> --new <text>\n' >&2; exit 2; }
    [[ -f "$1" ]] || { printf 'blk-toolkit: no such file: %s\n' "$1" >&2; exit 2; }
    # Action guard: warn (do not mutate) when the target is read-only.
    if [[ ! -w "$1" ]]; then
      printf 'blk-toolkit: target is not writable: %s\n' "$1" >&2
      exit 2
    fi
    ;;
  write)
    [[ $# -ge 1 ]] || { printf 'blk-toolkit: write needs <path>\n' >&2; exit 2; }
    if [[ "$1" == --* ]]; then
      printf 'blk-toolkit: write needs <path> first\n' >&2
      exit 2
    fi
    if [[ -e "$1" && ! -w "$1" ]]; then
      printf 'blk-toolkit: target is not writable: %s\n' "$1" >&2
      exit 2
    fi
    ;;
  find|grep)
    [[ $# -ge 1 ]] || { printf 'blk-toolkit: %s needs <pattern>\n' "$cmd" >&2; exit 2; }
    root="${2:-.}"
    [[ -e "$root" ]] || { printf 'blk-toolkit: no such root: %s\n' "$root" >&2; exit 2; }
    ;;
esac

"$tool" "$@"
exit $?
