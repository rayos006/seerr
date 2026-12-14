#!/usr/bin/env bash
# Run the Rayflix Seerr fork locally against the homelab's real services.
#
#   rayflix/dev/dev.sh            # port-forwards + `pnpm dev` on :5055
#   rayflix/dev/dev.sh --no-app   # port-forwards only
#
# First run: python3 rayflix/dev/pull-settings.py
# Plex and Tautulli are reached at their public hostnames; the *arrs only
# exist in-cluster, so they're port-forwarded to 127.0.0.1 on their own ports.
set -euo pipefail

cd "$(dirname "$0")/../.."
export KUBECONFIG="${KUBECONFIG:-$HOME/.kube/homie-lab.yaml}"

# namespace service port
FORWARDS=(
  "radarr   radarr   7878"
  "sonarr   sonarr   8989"
  "chaptarr chaptarr 8789"
)

pids=()
cleanup() { for p in "${pids[@]}"; do pkill -P "$p" 2>/dev/null || true; kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT INT TERM

for f in "${FORWARDS[@]}"; do
  read -r ns svc port <<<"$f"
  (
    # port-forward drops on pod restarts; keep it alive.
    while true; do
      kubectl -n "$ns" port-forward "svc/$svc" "$port:$port" >/dev/null 2>&1 || true
      sleep 2
    done
  ) &
  pids+=("$!")
  echo "forwarding $svc -> 127.0.0.1:$port"
done

if [[ "${1:-}" == "--no-app" ]]; then
  echo "port-forwards running; Ctrl-C to stop"
  wait
  exit 0
fi

if [[ ! -f config/settings.json ]]; then
  echo "config/settings.json missing: run python3 rayflix/dev/pull-settings.py" >&2
  exit 1
fi

# shellcheck disable=SC1091
source "$HOME/.nvm/nvm.sh" >/dev/null
nvm use 22 >/dev/null

# Hardcover API token lives outside the repo so it can't be committed.
HARDCOVER_TOKEN_FILE="$HOME/.config/rayflix/hardcover-token"
if [[ -f "$HARDCOVER_TOKEN_FILE" ]]; then
  HARDCOVER_API_TOKEN="$(<"$HARDCOVER_TOKEN_FILE")"
  export HARDCOVER_API_TOKEN
else
  echo "warning: $HARDCOVER_TOKEN_FILE missing; audiobook search will fail" >&2
fi

# Local SQLite DB in config/db (gitignored). Dev mode builds the schema from
# entities; the first Plex sign-in by the server owner becomes the admin.
export PORT=5055
pnpm dev
