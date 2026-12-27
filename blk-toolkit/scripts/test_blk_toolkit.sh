#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Planted bad-artifact tests for blk-toolkit dispatcher.
set -uo pipefail

SCRIPT=/home/anonymous/Projects/pi-plugins/blk-toolkit/scripts/blk-toolkit.sh
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
pass=0
fail=0

check() {
  local name="$1" expect="$2"; shift 2
  local out
  out=$("$@" 2>&1)
  local code=$?
  if [[ "$code" == "$expect" ]]; then
    pass=$((pass + 1))
  else
    printf 'FAIL %s: expected exit %s, got %s (%s)\n' "$name" "$expect" "$code" "$out" >&2
    fail=$((fail + 1))
  fi
}

printf 'alpha\nbeta\ngamma\n' > "$TMP/f.txt"

# bad args / unknown command
check "unknown command" 2 bash "$SCRIPT" bogus
check "read missing arg" 2 bash "$SCRIPT" read
check "read missing file" 2 bash "$SCRIPT" read "$TMP/nope.txt"
check "edit missing flags" 2 bash "$SCRIPT" edit "$TMP/f.txt" --old alpha
check "edit missing file" 2 bash "$SCRIPT" edit "$TMP/nope.txt" --old a --new b
check "write extra arg" 2 bash "$SCRIPT" write "$TMP/a" "$TMP/b"
check "grep missing root" 2 bash "$SCRIPT" grep alpha "$TMP/nope"

# happy path + real exit contract from Blood binaries
check "read ok" 0 bash "$SCRIPT" read "$TMP/f.txt"
check "read range" 0 bash "$SCRIPT" read "$TMP/f.txt" --offset 2 --limit 1
check "write ok" 0 bash -c "printf 'READY\n' | bash '$SCRIPT' write '$TMP/out.txt'"
[[ "$(cat "$TMP/out.txt")" == "READY" ]] || { printf 'FAIL write content\n' >&2; fail=$((fail + 1)); } || pass=$((pass + 1))
check "edit ok" 0 bash "$SCRIPT" edit "$TMP/out.txt" --old READY --new DONE
printf 'a a\n' > "$TMP/dup.txt"
check "edit duplicate" 4 bash "$SCRIPT" edit "$TMP/dup.txt" --old a --new b
check "edit not found" 3 bash "$SCRIPT" edit "$TMP/dup.txt" --old ZZZ --new b
check "edit dry-run" 0 bash "$SCRIPT" edit "$TMP/out.txt" --old DONE --new OK --dry-run --json
check "read json" 0 bash "$SCRIPT" read "$TMP/f.txt" --json
check "read truncated" 0 bash "$SCRIPT" read "$TMP/f.txt" --max-bytes 4
check "write json" 0 bash -c "printf 'OK\n' | bash '$SCRIPT' write '$TMP/j.txt' --json"
check "grep json" 0 bash "$SCRIPT" grep beta "$TMP/f.txt" --json
check "grep max-count" 0 bash "$SCRIPT" grep a "$TMP/f.txt" --max-count 1
check "find sorted" 0 bash "$SCRIPT" find "*.txt" "$TMP" --sort
check "find ok" 0 bash "$SCRIPT" find '*.txt' "$TMP"
check "grep hit" 0 bash "$SCRIPT" grep beta "$TMP/f.txt"
check "grep miss" 1 bash "$SCRIPT" grep ZZZ "$TMP/f.txt"

# action guard: read-only target must be refused before mutation
printf 'locked\n' > "$TMP/ro.txt"
chmod 444 "$TMP/ro.txt"
check "edit read-only" 2 bash "$SCRIPT" edit "$TMP/ro.txt" --old locked --new open
check "write read-only" 2 bash -c "printf 'x' | bash '$SCRIPT' write '$TMP/ro.txt'"

check "grep context" 0 bash "$SCRIPT" grep beta "$TMP/f.txt" -C 1 -n
check "grep count" 0 bash "$SCRIPT" grep beta "$TMP/f.txt" --count

check "read grep" 0 bash "$SCRIPT" read "$TMP/f.txt" --grep beta
check "read tail" 0 bash "$SCRIPT" read "$TMP/f.txt" --tail 1

printf 'blk-toolkit tests: %s passed, %s failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
