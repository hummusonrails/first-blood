#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
version=0.0.27
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)
    platform=macos-arm64
    sha=cc95dee3f8a31e936fe7514a99278d6b0498cbb72079a117b37cb08515e1ce2a ;;
  Linux-x86_64)
    platform=linux-x86_64
    sha=cf8ed8424b7a6bf28425c3464ba9f4d4c005bd0a3c424a14df612ece0e28878a ;;
  Linux-aarch64|Linux-arm64)
    platform=linux-arm64
    sha=ad4bcbe4fe12e65ca046b0d20f3ee0da6071c7149c9a466cf1626da9133971a8 ;;
  *) echo "No pinned Blood binary for this platform. See Docs/Getting-started.md." >&2; exit 1 ;;
esac
asset="blood-$version-$platform.tar.gz"
mkdir -p .tools .cache
if [[ -x .tools/blood/blood ]] && .tools/blood/blood --version | grep -Fq "$version"; then
  .tools/blood/blood --version
  exit 0
fi
tmp="$(mktemp -d .tools/blood.XXXXXXXX)"
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 3 "https://github.com/anomalyco/blood/releases/download/v$version/$asset" -o "$tmp/$asset"
if command -v sha256sum >/dev/null; then
  echo "$sha  $tmp/$asset" | sha256sum -c -
else
  echo "$sha  $tmp/$asset" | shasum -a 256 -c -
fi
tar -xzf "$tmp/$asset" -C "$tmp" blood std-store share/guide
mkdir -p .tools/blood
cp -R "$tmp/blood" "$tmp/std-store" "$tmp/share" .tools/blood/
.tools/blood/blood --version
