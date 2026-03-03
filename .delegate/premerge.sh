#!/usr/bin/env bash
set -e
# Created by delegate. Edit as needed.

# Resolve the path of THIS script, portable across bash, zsh, and others.
# Needed because $0 behaves differently when the script is sourced vs executed.
if [ -n "${BASH_VERSION:-}" ]; then
  _SELF="${BASH_SOURCE[0]}"
elif [ -n "${ZSH_VERSION:-}" ]; then
  eval '_SELF="${(%):-%x}"'   # zsh-only syntax, hidden from bash parser via eval
else
  _SELF="$0"                  # best-effort fallback
fi
SCRIPT_DIR="$(cd "$(dirname "$_SELF")" && pwd)"
WORKTREE_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
source "$SCRIPT_DIR/setup.sh"
cd "$WORKTREE_ROOT"

npm run build
