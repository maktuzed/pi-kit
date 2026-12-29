#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Install pinned Blood 0.0.25 for CI into $HOME/.local/blood and expose
# blood-0.0.25 in $HOME/.local/bin. Verifies the release SHA256SUMS entry.
set -euo pipefail
version="${BLOOD_VERSION:-0.0.25}"
host="${BLOOD_HOST:-linux-x86_64}"
base="https://github.com/anomalyco/blood/releases/download/v${version}"
archive="blood-${version}-${host}.tar.gz"
dest="${HOME}/.local/blood"
bin_dir="${HOME}/.local/bin"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$bin_dir"
curl -fsSL "$base/$archive" -o "$tmp/$archive"
curl -fsSL "$base/SHA256SUMS.txt" -o "$tmp/SHA256SUMS.txt"
awk -v archive="$archive" '$2 == archive { print $1 "  " $2 }' "$tmp/SHA256SUMS.txt" > "$tmp/archive.sha256"
[[ -s "$tmp/archive.sha256" ]] || { echo "missing SHA256SUMS entry for $archive" >&2; exit 1; }
(cd "$tmp" && sha256sum -c archive.sha256)
rm -rf "$dest"
mkdir -p "$dest"
tar -xzf "$tmp/$archive" -C "$dest"
if [[ ! -x "$dest/blood" || ! -s "$dest/std-store/sysroot.k2" ]]; then
  echo "unexpected Blood archive layout in $dest" >&2
  exit 1
fi
ln -sf "$dest/blood" "$bin_dir/blood-0.0.25"
"$bin_dir/blood-0.0.25" --version
