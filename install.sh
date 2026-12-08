#!/usr/bin/env bash
# opencode-workspace-kit — macOS / Linux entry point.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required (>= 22). Install from https://nodejs.org" >&2
  exit 1
fi

mode="setup"
args=()

for a in "$@"; do
  case "$a" in
    --verify)      mode="verify" ;;
    --sync-skills) mode="sync" ;;
    *)             args+=("$a") ;;
  esac
done

case "$mode" in
  verify) exec node "$root/bin/verify.mjs" ;;
  sync)   exec node "$root/bin/sync-skills.mjs" "${args[@]}" ;;
  *)      exec node "$root/bin/setup.mjs" "${args[@]}" ;;
esac
