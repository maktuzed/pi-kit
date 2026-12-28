#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Build all Blood utilities with blood-0.0.25 into bin/.
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
BLOOD=$(command -v blood-0.0.25)
mkdir -p "$ROOT/bin"
for dir in "$ROOT"/blk-*; do
  [[ -f "$dir/package.blood" ]] || continue
  name=$(basename "$dir")
  (cd "$dir" && "$BLOOD" check && "$BLOOD" lint && "$BLOOD" test && "$BLOOD" build)
  cp "$dir/${name//-/_}" "$ROOT/bin/$name"
  chmod +x "$ROOT/bin/$name"
  echo "built $ROOT/bin/$name"
done
