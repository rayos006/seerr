#!/usr/bin/env bash
# Fails when a core hook listed in rayflix/hooks.txt is missing (e.g. lost in
# a rebase onto a new upstream release). Run from the repo root:
#   rayflix/check-hooks.sh          check
#   rayflix/check-hooks.sh --update rewrite hooks.txt from the source
set -euo pipefail
cd "$(dirname "$0")/.."

current() {
  grep -rn "rayflix-hook:" --include='*.ts' --include='*.tsx' --include='*.js' \
    server src seerr-api.yml tailwind.config.js 2>/dev/null |
    grep -v '^server/extensions/' | grep -v '^src/extensions/' |
    sed -E 's/^([^:]+):[0-9]+:.*rayflix-hook: ([a-z0-9-]+).*/\1 \2/' |
    sort -u
}

if [[ "${1:-}" == "--update" ]]; then
  current > rayflix/hooks.txt
  echo "rayflix/hooks.txt: $(wc -l < rayflix/hooks.txt) hooks"
  exit 0
fi

missing=$(comm -23 <(sort -u rayflix/hooks.txt) <(current))
extra=$(comm -13 <(sort -u rayflix/hooks.txt) <(current))
if [[ -n "$extra" ]]; then
  echo "New hooks not in rayflix/hooks.txt (run with --update):"
  echo "$extra" | sed 's/^/  /'
fi
if [[ -n "$missing" ]]; then
  echo "MISSING rayflix hooks (re-apply them, see rayflix/HOOKS.md):" >&2
  echo "$missing" | sed 's/^/  /' >&2
  exit 1
fi
echo "All $(wc -l < rayflix/hooks.txt) rayflix hooks present."
