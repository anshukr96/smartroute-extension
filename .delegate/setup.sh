#!/usr/bin/env bash
set -e
# Created by delegate. Edit as needed.
# Copy directory tree using copy-on-write when available:
#   macOS (APFS) → cp -Rc (clonefile),  Linux (btrfs/XFS) → cp --reflink=auto
# Falls back to regular cp -r on other filesystems.
_cp_tree() { cp -Rc "$@" 2>/dev/null || cp -r --reflink=auto "$@" 2>/dev/null || cp -r "$@"; }

# Resolve the path of THIS script, portable across bash, zsh, and others.
# Needed because $0 behaves differently when the script is sourced vs executed.
if [ -n "${BASH_VERSION:-}" ]; then
  _SELF="${BASH_SOURCE[0]}"
elif [ -n "${ZSH_VERSION:-}" ]; then
  eval '_SELF="${(%):-%x}"'   # zsh-only syntax, hidden from bash parser via eval
else
  _SELF="$0"                  # best-effort fallback
fi
WORKTREE_ROOT="$(cd "$(dirname "$_SELF")/.." && pwd)"

MAIN_REPO="$(cd "$(git -C "$WORKTREE_ROOT" rev-parse --git-common-dir 2>&1)/.." 2>/dev/null && pwd)"
cd "$WORKTREE_ROOT"
# Layer 1: copy node_modules from main repo (fast bootstrap)
if [ ! -d node_modules ] && [ -d "$MAIN_REPO/node_modules" ]; then
  _cp_tree "$MAIN_REPO/node_modules" node_modules
fi
# Layer 2: install from cache (offline, catches deltas)
npm install --prefer-offline --silent 2>/dev/null || true
# Layer 3: install with network (catches anything missing)
npm ci --silent 2>/dev/null || true

export PATH="$WORKTREE_ROOT/node_modules/.bin:$PATH"
