#!/usr/bin/env bash
# Prepare a local, fast-forwardable Pages commit without touching the checkout.
set -euo pipefail
cd "$(dirname "$0")/.."
branch=refs/heads/gh-pages
if [[ "$(git branch --show-current)" != main || -n "$(git status --porcelain)" ]]; then
  echo 'Prepare Pages from a clean main checkout.' >&2
  exit 1
fi
if git worktree list --porcelain | grep -Fxq "branch $branch"; then
  echo 'Close the checked-out gh-pages worktree before preparing a release.' >&2
  exit 1
fi

source_commit="$(git rev-parse --short HEAD)"
previous="$(git rev-parse --verify -q "$branch" || true)"
remote="$(git rev-parse --verify -q refs/remotes/origin/gh-pages || true)"
parent="${previous:-$remote}"
if [[ -n "$remote" ]] && ! git merge-base --is-ancestor "$remote" "$parent"; then
  echo 'Local gh-pages is behind or diverged from origin. Reconcile the branches first.' >&2
  exit 1
fi

# Use a fresh index rooted at dist. Only release files listed here can enter it.
tmp="$(mktemp -d "$PWD/.cache/pages.XXXXXXXX")"
trap 'rm -rf "$tmp"' EXIT
export GIT_INDEX_FILE="$tmp/index"
export GIT_DIR="$(git rev-parse --absolute-git-dir)"
export GIT_WORK_TREE="$PWD/dist"
cd dist
git read-tree --empty
git add -f -- .nojekyll index.html app.js app.css chunk-*.js first-blood.cjs first-blood.cjs.sha256 pulse.wasm social.png \
  LICENSE.txt THIRD_PARTY_NOTICES.txt arbitrum.svg blood.svg \
  fonts/OpenMono-OFL.txt fonts/anton-OFL.txt fonts/anton.woff2 \
  fonts/openmono-brand-700.woff2 fonts/openmono-kinky-400.woff2
git update-index --chmod=-x pulse.wasm
tree="$(git write-tree)"
if [[ -n "$parent" && "$tree" = "$(git rev-parse "$parent^{tree}")" ]]; then
  echo "Pages is already built from these files."
  exit 0
fi
set --
if [[ -n "$parent" ]]; then set -- -p "$parent"; fi
commit="$(git commit-tree "$tree" "$@" -m "Publish First Blood from $source_commit")"
git update-ref "$branch" "$commit" "$previous"
echo "Prepared gh-pages at $commit. Review the tree before pushing."
