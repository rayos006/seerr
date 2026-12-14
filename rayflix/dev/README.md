# Local development

Runs the fork on `http://localhost:5055` against the homelab's real Plex,
Radarr, Sonarr, Tautulli and Chaptarr, with a throwaway local database.

## One-time setup

```sh
source ~/.nvm/nvm.sh && nvm install 22 && nvm use 22
corepack enable && corepack prepare pnpm@10.24.0 --activate
CYPRESS_INSTALL_BINARY=0 pnpm install --frozen-lockfile

# WSL here is Ubuntu 20.04 (glibc 2.31); the prebuilt sqlite3 needs 2.38.
npm_config_build_from_source=true pnpm rebuild sqlite3

python3 rayflix/dev/pull-settings.py      # --force to refresh later

# Hardcover API token (hardcover.app → Settings → API), outside the repo:
mkdir -p ~/.config/rayflix && (umask 077; cat > ~/.config/rayflix/hardcover-token)
```

`dev.sh` exports it as `HARDCOVER_API_TOKEN`.

`pull-settings.py` copies the live `settings.json` into `config/` (gitignored)
and makes it safe for local use: *arr hostnames point at `127.0.0.1`, every
notification agent is **disabled**, `applicationUrl` is localhost, and CSRF
and trust-proxy are off.

## Run

```sh
rayflix/dev/dev.sh             # port-forwards + pnpm dev (hot reload)
rayflix/dev/dev.sh --no-app    # port-forwards only
```

| Service | How it's reached |
|---|---|
| Plex | `rayflix.tv:443` (public) |
| Tautulli | `metrics.rayflix.tv:443` (public) |
| Radarr | port-forward `127.0.0.1:7878/radarr` |
| Sonarr | port-forward `127.0.0.1:8989/sonarr` |
| Chaptarr | port-forward `127.0.0.1:8789` |

Needs `~/.kube/homie-lab.yaml` (override with `KUBECONFIG`).

## Database

Dev mode uses SQLite at `config/db/db.sqlite3` and builds the schema from the
entities (`synchronize: true`), so migrations are **not** exercised. Sign in
with the Plex server owner's account first: that user becomes the local admin.
Import other Plex users from Users if you need them.

Delete `config/db/db.sqlite3` to start over.

Before shipping, migrations must be tested against Postgres with
`DB_TYPE=postgres` (dev Postgres runs migrations on start).

## Careful

The local instance talks to the **real** Radarr, Sonarr and Chaptarr.
Approving a request locally adds it there for real, exactly as production
would. Notifications are off, so nobody else hears about it.
