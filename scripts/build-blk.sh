#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Build all Blood utilities with Blood 0.0.25 into bin/.
# Usage: scripts/build-blk.sh [--help] (BLOOD=/path/to/blood override)
set -euo pipefail

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  printf '%s\n' 'usage: scripts/build-blk.sh' \
    'Build blk-* Blood packages into bin/ (BLOOD=path overrides blood-0.0.25).'
  exit 0
fi
if [[ $# -ne 0 ]]; then
  printf 'build-blk: unexpected argument: %s\nusage: scripts/build-blk.sh [--help]\n' "$1" >&2
  exit 2
fi

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
BLOOD=${BLOOD:-blood-0.0.25}
if [[ "$BLOOD" == */* ]]; then
  [[ -x "$BLOOD" ]] || { printf 'build-blk: Blood compiler not executable: %s\n' "$BLOOD" >&2; exit 127; }
else
  BLOOD=$(command -v "$BLOOD") || { printf 'build-blk: Blood compiler not found: %s\n' "$BLOOD" >&2; exit 127; }
fi
mkdir -p "$ROOT/bin"
for dir in "$ROOT"/blk-*; do
  [[ -f "$dir/package.blood" ]] || continue
  name=$(basename "$dir")
  (cd "$dir" && "$BLOOD" check && "$BLOOD" lint && "$BLOOD" test && "$BLOOD" build)
  cp "$dir/${name//-/_}" "$ROOT/bin/$name"
  chmod +x "$ROOT/bin/$name"
  echo "built $ROOT/bin/$name"
done
