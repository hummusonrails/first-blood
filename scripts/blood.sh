#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
compiler="$PWD/.tools/blood/blood"
if [[ ! -x "$compiler" ]]; then
  compiler="$(command -v blood || true)"
fi
if [[ ! -x "$compiler" ]]; then
  echo 'Blood 0.0.27 is required. Run pnpm bootstrap first.' >&2
  exit 1
fi
mkdir -p .cache
export XDG_CACHE_HOME="$PWD/.cache"
export BLOOD_JOBS=2 BLOOD_OFFLINE=1
cd engine
if [[ "$1" == build ]]; then
  if [[ -z "$(printenv BLOOD_WASM_LD || true)" ]] && ! command -v wasm-ld >/dev/null && command -v rustc >/dev/null; then
    linker="$(rustc --print sysroot)/lib/rustlib/$(rustc -vV | awk '/^host:/ {print $2}')/bin/gcc-ld/wasm-ld"
    if [[ -x "$linker" ]]; then
      export BLOOD_WASM_LD="$linker"
    fi
  fi
  exec "$compiler" build --target wasm32-unknown-unknown --emit cdylib --release -o ../.cache/pulse.wasm
fi
exec "$compiler" "$@"
