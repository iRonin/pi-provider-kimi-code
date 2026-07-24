#!/usr/bin/env bash
# Sync this extension to the pi local-packages runtime dir.
#
# kimi-code is a LOCAL-PACKAGE extension: pi loads it via jiti from
# ~/.pi/agent/local-packages/pi-provider-kimi-code, and ronin loads it via
# `-e <path>` during bake-derivation. BOTH resolve dependencies from the
# package's OWN node_modules (Node walks up from <path>/index.ts) — pi's jiti
# loader aliases only the @earendil-works/pi-* packages + typebox, NOT
# third-party deps.
#
# Therefore the `npm install` below is MANDATORY: 0.6.8+ imports
# `proper-lockfile` (auth credential-lock), which is not aliased and will NOT
# resolve without its own node_modules. node_modules is gitignored, so this
# install must run on EVERY sync or the extension fails to load at runtime.
#
# Usage: scripts/sync-local-package.sh [target-dir]
#   target-dir defaults to $PI_LOCAL_PACKAGE_DIR or
#   ~/.pi/agent/local-packages/pi-provider-kimi-code
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${1:-${PI_LOCAL_PACKAGE_DIR:-$HOME/.pi/agent/local-packages/pi-provider-kimi-code}}"

echo "==> syncing $REPO_ROOT -> $TARGET"
mkdir -p "$TARGET"
# Mirror .gitignore excludes; --delete removes stale files from prior versions.
rsync -a --delete \
  --exclude '.git' \
  --exclude 'node_modules' \
  --exclude '*.tgz' \
  --exclude '.claude' \
  --exclude 'storage' \
  --exclude '.doc-review' \
  --exclude '.pi' \
  --exclude 'pi-session-*.html' \
  "$REPO_ROOT/" "$TARGET/"

echo "==> installing runtime deps (proper-lockfile) into $TARGET"
# --omit=dev --omit=peer: install only proper-lockfile (+ graceful-fs/retry/
# signal-exit). The @earendil-works/pi-* peers are provided by pi's loader
# aliases and must NOT be installed here.
(cd "$TARGET" && npm install --omit=dev --omit=peer --no-audit --no-fund)

echo "==> stamping PROVENANCE"
COMMIT="$(git -C "$REPO_ROOT" rev-parse HEAD)"
BRANCH="$(git -C "$REPO_ROOT" branch --show-current 2>/dev/null || echo detached)"
VERSION="$(node -e "process.stdout.write(require(process.argv[1]).version)" "$REPO_ROOT/package.json")"
cat > "$TARGET/PROVENANCE" <<EOF
iRonin/pi-provider-kimi-code v$VERSION
commit $COMMIT ($BRANCH)
synced $(date +%Y-%m-%d) from $REPO_ROOT
runtime deps: npm install --omit=dev --omit=peer (proper-lockfile)
EOF

echo "==> done. PROVENANCE:"
cat "$TARGET/PROVENANCE"
