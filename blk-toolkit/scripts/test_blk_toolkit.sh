#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Contract tests for the transparent blk-toolkit dispatcher and blk-* CLI streams.
set -uo pipefail

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/blk-toolkit.sh"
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

fail_check() {
  printf 'FAIL %s\n' "$1" >&2
  fail=$((fail + 1))
}

pass_check() {
  pass=$((pass + 1))
}

printf 'alpha\nbeta\ngamma\n' > "$TMP/f.txt"

# bad args / unknown command
check "unknown command" 2 bash "$SCRIPT" bogus
for cmd in read edit write find grep; do
  check "$cmd --help" 0 bash "$SCRIPT" "$cmd" --help
done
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
if cmp -s "$TMP/out.txt" <(printf 'READY\n'); then pass_check; else fail_check "write preserves stdin bytes"; fi
check "edit ok" 0 bash "$SCRIPT" edit "$TMP/out.txt" --old READY --new DONE
printf 'a a\n' > "$TMP/dup.txt"
check "edit duplicate" 2 bash "$SCRIPT" edit "$TMP/dup.txt" --old a --new b
check "edit not found" 2 bash "$SCRIPT" edit "$TMP/dup.txt" --old ZZZ --new b
check "edit dry-run" 0 bash "$SCRIPT" edit "$TMP/out.txt" --old DONE --new OK --dry-run --json
check "read json" 0 bash "$SCRIPT" read "$TMP/f.txt" --json
check "write json" 0 bash -c "printf 'OK\n' | bash '$SCRIPT' write '$TMP/j.txt' --json"
check "grep json" 0 bash "$SCRIPT" grep beta "$TMP/f.txt" --json
check "grep max-count" 0 bash "$SCRIPT" grep a "$TMP/f.txt" --max-count 1
check "grep flags first" 0 bash "$SCRIPT" grep --hidden beta "$TMP/f.txt"
check "grep dead --type rejected" 2 bash "$SCRIPT" grep beta "$TMP/f.txt" --type f
check "find sorted" 0 bash "$SCRIPT" find "*.txt" "$TMP"
check "find dead --sort rejected" 2 bash "$SCRIPT" find "*.txt" "$TMP" --sort
check "find ok" 0 bash "$SCRIPT" find '*.txt' "$TMP"
check "grep hit" 0 bash "$SCRIPT" grep beta "$TMP/f.txt"
check "grep miss" 1 bash "$SCRIPT" grep ZZZ "$TMP/f.txt"

# stream purity: stdout is data, stderr is diagnostics, exact bytes preserved
printf 'one\ntwo' > "$TMP/nonl.txt"
out=$(bash "$SCRIPT" read "$TMP/nonl.txt" 2>"$TMP/nonl.err")
code=$?
if [[ "$code" == 0 && "$out" == $'one\ntwo' && ! -s "$TMP/nonl.err" ]]; then pass_check; else fail_check "read preserves missing trailing newline without stderr"; fi

bash "$SCRIPT" read "$TMP/f.txt" > "$TMP/whole.out" 2> "$TMP/whole.err"
code=$?
if [[ "$code" == 0 ]] && cmp -s "$TMP/whole.out" "$TMP/f.txt" && [[ ! -s "$TMP/whole.err" ]]; then pass_check; else fail_check "read whole file is byte-exact on stdout and silent on stderr"; fi

bash "$SCRIPT" read "$TMP/f.txt" --max-bytes 6 > "$TMP/trunc.out" 2> "$TMP/trunc.err"
code=$?
if [[ "$code" == 0 ]] && cmp -s "$TMP/trunc.out" <(printf 'alpha\n') && grep -q '^\[Showing lines 1-1 of 3\. Use --offset 2 to continue\.\]$' "$TMP/trunc.err" && ! grep -q 'Showing lines' "$TMP/trunc.out"; then pass_check; else fail_check "read truncation data stays on stdout and notice goes to stderr"; fi

# wrapper expands ~ itself (binary owns expansion, wrapper only execs)
check "read home via wrapper" 0 env HOME="$TMP" bash "$SCRIPT" read "~/f.txt"
check "find home via wrapper" 0 env HOME="$TMP" bash "$SCRIPT" find '*.txt' '~'

# stdin is a first-class read stream
out=$(printf 'one\ntwo' | bash "$SCRIPT" read - 2>"$TMP/stdin.err")
code=$?
if [[ "$code" == 0 && "$out" == $'one\ntwo' && ! -s "$TMP/stdin.err" ]]; then pass_check; else fail_check "read - preserves stdin bytes"; fi

# POSIX end-of-options marker: option-like paths and patterns after --
printf 'dash\n' > "$TMP/-dash.txt"
out=$(cd "$TMP" && bash "$SCRIPT" read -- -dash.txt 2>"$TMP/dash.err")
code=$?
if [[ "$code" == 0 && "$out" == "dash" && ! -s "$TMP/dash.err" ]]; then pass_check; else fail_check "read -- accepts option-like path"; fi
(cd "$TMP" && bash "$SCRIPT" edit --old dash --new DASH -- -dash.txt)
code=$?
if [[ "$code" == 0 && "$(cat "$TMP/-dash.txt")" == "DASH" ]]; then pass_check; else fail_check "edit -- accepts option-like path"; fi
printf 'written\n' | (cd "$TMP" && bash "$SCRIPT" write -- -dash-out.txt)
code=$?
if [[ "$code" == 0 && "$(cat "$TMP/-dash-out.txt")" == "written" ]]; then pass_check; else fail_check "write -- accepts option-like path"; fi
printf -- '-needle\n' > "$TMP/-pat.txt"
(cd "$TMP" && bash "$SCRIPT" grep -- -needle -pat.txt >/dev/null)
code=$?
if [[ "$code" == 0 ]]; then pass_check; else fail_check "grep -- accepts option-like pattern and root"; fi
(cd "$TMP" && bash "$SCRIPT" find -- '-dash.txt' >/dev/null)
code=$?
if [[ "$code" == 0 ]]; then pass_check; else fail_check "find -- accepts option-like pattern"; fi

# action guard lives in the binaries (atomic writes cannot bypass file mode bits)
printf 'locked\n' > "$TMP/ro.txt"
chmod 444 "$TMP/ro.txt"
check "edit read-only" 1 bash "$SCRIPT" edit "$TMP/ro.txt" --old locked --new open
check "edit read-only dry-run" 0 bash "$SCRIPT" edit "$TMP/ro.txt" --old locked --new open --dry-run --json
check "write read-only" 1 bash -c "printf 'x' | bash '$SCRIPT' write '$TMP/ro.txt'"
if [[ "$(cat "$TMP/ro.txt")" == "locked" ]]; then pass_check; else fail_check "read-only target unchanged"; fi
out=$(printf 'nope' | bash "$SCRIPT" write "$TMP/ro.txt" --dry-run --json 2>"$TMP/ro-dry.err"); code=$?
if [[ "$code" == 0 && "$out" == *'"dry_run":true'* && ! -s "$TMP/ro-dry.err" ]]; then pass_check; else fail_check "read-only dry-run write allowed"; fi
out=$(bash "$SCRIPT" edit "$TMP/ro.txt" --old locked --new changed --json 2>"$TMP/ro-edit.err"); code=$?
if [[ "$code" == 1 && -z "$out" && -s "$TMP/ro-edit.err" ]]; then pass_check; else fail_check "failed edit emits no JSON on stdout"; fi

# grep IO error is 2, distinct from 1 = no matches
printf 'secret\n' > "$TMP/secret.txt"
chmod 000 "$TMP/secret.txt"
check "grep unreadable file is error 2" 2 bash "$SCRIPT" grep secret "$TMP/secret.txt"
chmod 644 "$TMP/secret.txt"

check "help" 0 bash "$SCRIPT" help

printf 'blk-toolkit tests: %s passed, %s failed\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
