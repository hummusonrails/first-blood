#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../contracts"
command -v forge >/dev/null || { echo 'Foundry is required to build Pulse.sol.' >&2; exit 1; }
# Prefer the installed compiler on an offline workstation. All comparisons of
# runtime code use the artifact produced by that same local build.
if command -v solc >/dev/null; then
  export FOUNDRY_SOLC="$(command -v solc)"
fi
export RAYON_NUM_THREADS=2
exec forge "$@"
