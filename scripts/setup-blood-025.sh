#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Add Blood 0.0.25 alongside the existing system Blood 0.0.23 in /etc/nixos/blood.nix.
# System `blood` stays on 0.0.23 for other software; `blood-0.0.25` is available for pi-kit.
# Usage: sudo bash scripts/setup-blood-025.sh [--dry-run]
set -euo pipefail

DRY_RUN=0
case "${1:-}" in
  "") ;;
  --dry-run) DRY_RUN=1 ;;
  --help|-h)
    printf '%s\n' 'usage: sudo bash scripts/setup-blood-025.sh [--dry-run]' \
      'Add Blood 0.0.25 alongside system Blood in /etc/nixos/blood.nix (NixOS only).'
    exit 0
    ;;
  *)
    printf 'setup-blood-025: unknown argument: %s\nusage: sudo bash scripts/setup-blood-025.sh [--dry-run]\n' "$1" >&2
    exit 2
    ;;
esac
[[ $# -le 1 ]] || { echo "usage: sudo bash scripts/setup-blood-025.sh [--dry-run]" >&2; exit 2; }

BLOOD_NIX=/etc/nixos/blood.nix
VERSION=0.0.25
SHA_SRI='sha256-DF6Qh37aKhdFANvgLzezWwxedxp+YJGbPrQstRf9foQ='

[[ -f "$BLOOD_NIX" ]] || { echo "missing $BLOOD_NIX" >&2; exit 1; }
if [[ "$DRY_RUN" -eq 0 ]]; then
  [[ "$(id -u)" -eq 0 ]] || { echo "run as root (sudo) or use --dry-run" >&2; exit 1; }
fi
grep -q 'blood-0.0.25' "$BLOOD_NIX" && { echo "already configured"; exit 0; }
if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "Would back up $BLOOD_NIX, add blood_025, and run: nixos-rebuild switch"
  exit 0
fi

cp -a "$BLOOD_NIX" "${BLOOD_NIX}.bak-$(date +%Y%m%d-%H%M%S)"

python3 - "$BLOOD_NIX" "$VERSION" "$SHA_SRI" <<'PY'
import sys
path, version, sri = sys.argv[1:4]
s = open(path, encoding="utf8").read()
assert "in\n{\n  environment.systemPackages = [" in s, "unexpected blood.nix layout"

extra = '''
  blood_025 = pkgs.stdenv.mkDerivation rec {
    pname = "blood";
    version = "%s";
    src = pkgs.fetchurl {
      url = "https://github.com/anomalyco/blood/releases/download/v${version}/blood-${version}-linux-x86_64.tar.gz";
      hash = "%s";
    };
    sourceRoot = ".";
    installPhase = \'\'
      runHook preInstall
      mkdir -p $out/libexec/blood $out/bin
      cp -r . $out/libexec/blood/
      chmod +x $out/libexec/blood/blood $out/libexec/blood/blood-dev
      ln -s $out/libexec/blood/blood $out/bin/blood-0.0.25
      ln -s $out/libexec/blood/blood-dev $out/bin/blood-dev-0.0.25
      runHook postInstall
    \'\';
    dontBuild = true;
    dontStrip = true;
    meta = {
      description = "Blood programming language toolchain 0.0.25 (side-by-side)";
      homepage = "https://github.com/anomalyco/blood";
      platforms = [ "x86_64-linux" ];
    };
  };
''' % (version, sri)

# Insert the second derivation right before the closing `in` of the let block.
s = s.replace("\nin\n{\n  environment.systemPackages = [", extra + "\nin\n{\n  environment.systemPackages = [", 1)
s = s.replace("    blood\n", "    blood\n    blood_025\n", 1)
open(path, "w", encoding="utf8").write(s)
PY

echo "Updated $BLOOD_NIX"
echo "  system 'blood' remains 0.0.23"
echo "  'blood-0.0.25' / 'blood-dev-0.0.25' added for pi-kit"

nixos-rebuild switch
echo "blood:        $(blood --version)"
echo "blood-0.0.25: $(blood-0.0.25 --version)"
