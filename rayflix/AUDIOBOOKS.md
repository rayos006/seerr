# Rayflix: audiobook requests in Seerr

Status: design draft v2, 2026-12-13. Backend: Chaptarr (Readarr fork).
Metadata: Hardcover (search, browse, details), Audnexus (narrator/runtime).

## Goal

Audiobooks are a **first-class media type** next to movies and series:
they show up in search, on Discover, in the request list and Recent
Requests, use the normal approve/decline flow, notifications, quotas and
permissions, and admins configure Chaptarr under Settings → Services.

## Strategy: first-class type, guard-and-delegate

Audiobooks live in the **core `media` and `media_request` tables** with
`mediaType = 'audiobook'`. Core code that branches on movie/tv gets a
one-line guard at the top of the branch that hands audiobooks to
extension code:

```ts
if (isAudiobook(entity)) return audiobookHooks.afterRequestUpdate(event);
```

```tsx
if (request.type === MediaType.AUDIOBOOK) return <AudiobookRequestCard request={request} />;
```

Rules that keep upstream merges cheap:

1. **All logic lives in new files**: `server/extensions/audiobooks/**`,
   `src/extensions/audiobooks/**`, `src/pages/audiobook/**`.
2. **Core edits are guards, slots or enum/list entries only**: never
   logic, never reformatting. Each is 1–3 lines and imports from the
   extension.
3. **All core edits sit in one commit** (`rayflix: core hooks`) at the
   bottom of the branch, so a rebase conflict can only happen there.
4. **Adding `AUDIOBOOK` to the `MediaType` enum is deliberate**: when
   upstream adds a new `Record<MediaType, …>` or exhaustive switch,
   TypeScript fails the build and points at the new spot to guard.
5. `rayflix/HOOKS.md` lists every hook. CI greps for each marker comment
   (`// rayflix-hook: <name>`) so a hook lost in a rebase fails the build.

### Identity: Hardcover ID in `tmdbId`

`media.tmdbId` holds the **Hardcover book ID** for audiobook rows. The
table's lookups are keyed on `(tmdbId, mediaType)`, so core helpers like
`Media.getMedia(id, type)` and `Media.getRelatedMedia(items)` (which
attach status badges to search results) work unchanged, and **the core
`media` table needs no migration**. Extension code exposes it as
`hardcoverId` so the overload stays out of sight. Chaptarr accepts the
same ID as `hc:<id>`. Notification links built as
`/${mediaType}/${tmdbId}` become `/audiobook/<hardcoverId>`, which is our
detail page.

Trade-off: the column name lies for one media type. The alternative, a
new `hardcoverId` column, means a core migration and edits to every
`(tmdbId, mediaType)` lookup.

## User-facing integration

| Surface | What users see | Core edit |
|---|---|---|
| Sidebar + mobile menu | "Audiobooks" under Movies / Series | +1 link entry each |
| Discover home | "Trending Audiobooks" and "Popular Audiobooks" sliders; reorderable/hideable in the existing slider editor | +2 `DiscoverSliderType` values, +2 `defaultSliders` entries, +1 case in `Discover/index.tsx` |
| `/discover/audiobooks` | Grid browse with genre filter | none (new page) |
| Search | An "Audiobooks" row above the TMDB results for the same query | +1 slot in `Search/index.tsx` |
| `/audiobook/[id]` | Detail page in the same layout as movie details: cover, author, narrator, runtime, series, synopsis, status, request button, admin manage panel | none (new page) |
| Request button/modal | Same `RequestButton` style; simple confirm modal with quota info | +1 guard in `RequestModal` |
| Request list `/requests` | Audiobook requests mixed in; "Audiobooks" option in the media-type filter | +1 guard in `RequestItem`, +1 filter option |
| Recent Requests slider | Audiobook cards mixed in | +1 guard in `RequestCard` |
| Recently Added slider | Audiobooks that became available | +1 guard in its card renderer |
| Approve / decline / edit | Same buttons, same endpoints | none (core endpoints, guarded subscriber) |
| Manage slide-over (admin) | "Open in Chaptarr", remove from Chaptarr, clear data | +1 guard in `ManageSlideOver` |
| User profile | Audiobook quota next to movie/series quota | +1 slot |
| User permissions | "Request Audiobooks", "Auto-Approve Audiobooks" toggles | see Permissions |
| Settings → Services | Chaptarr server card next to Radarr/Sonarr, same modal style (host, API key, test, profiles, root folder) | +1 slot in `SettingsServices` |
| Settings → Users | Default audiobook quota | +1 slot |
| Settings → Jobs | "Chaptarr Scan" job, runnable like Radarr/Sonarr Scan | +1 `JobId`, +1 schedule entry |
| Notifications | Same agents and same user preferences, with real `media` and `request` objects | none (payload built in extension) |

Covers are near-square, so audiobook cards are our own `AudiobookCard`
(TitleCard's styling, hover and status badge, cover drawn
`object-contain` on a blurred backdrop) rather than a 2:3 crop.

## Backend touch points

| File | Hook |
|---|---|
| `server/constants/media.ts` | `AUDIOBOOK = 'audiobook'` |
| `server/index.ts` | mount `/api/v1/audiobook` after session, before OpenApiValidator; `startAudiobookJobs()` |
| `server/routes/request.ts` | `POST /request`: if `mediaType === 'audiobook'`, delegate creation (quota, auto-approve, dedupe) |
| `server/subscriber/MediaRequestSubscriber.ts` | guard at the top of afterInsert / afterUpdate / notification builders → extension sends to Chaptarr and builds notifications |
| `server/lib/availabilitySync.ts` | skip audiobook media (the Chaptarr job owns their availability) |
| `server/routes/media.ts` | delete-from-service guard → Chaptarr |
| `server/entity/User.ts` + `QuotaResponse` | add `audiobook` quota |
| `server/lib/permissions.ts` | permission bits (below) |
| `server/lib/settings/index.ts` | `chaptarr: ChaptarrSettings[]` (array like radarr/sonarr), `'chaptarr-scan'` JobId |
| `server/datasource.ts` | `...audiobookEntities` (extension-only tables) |
| `seerr-api.yml` | add `audiobook` to the `mediaType` enums on `/request` and `/media` |

Everything else (Hardcover client, Audnexus client, Chaptarr client
extending `ServarrBase`, request creation, Chaptarr add/search, sync job,
notification payloads, `/api/v1/audiobook/*` routes) is new files.

### Extension-only tables

- `audiobook_metadata` (media FK, title, author, narrator, cover, ASIN,
  series, runtime): a snapshot so request lists render without calling
  Hardcover, refreshed by the sync job.
- `audiobook_user_settings` (user FK, quotaLimit, quotaDays): per-user
  audiobook quota. This avoids new `user` columns.

### Permissions

Only bit `2^29` is free below the 32-bit signed limit, and the `user`
table stores permissions as a Postgres `integer`, so there's room for
exactly one new core bit.

- `REQUEST_AUDIOBOOK = 536870912` in the core enum, a real toggle in
  `PermissionEdit` under "Request" (+1 item).
- Auto-approve for audiobooks follows `AUTO_APPROVE`, plus a per-user
  `autoApprove` flag in `audiobook_user_settings`, shown as a toggle
  under "Auto-Approve" through a slot in `PermissionEdit`.

Risk: upstream takes bit 2^29 later. Startup asserts it's unused by any
other core permission, so a collision fails loudly rather than granting
the wrong thing.

### Request lifecycle

1. `POST /api/v1/request {mediaType:'audiobook', mediaId:<hardcoverId>}`
   → guard → extension upserts `media` (status PENDING) and
   `audiobook_metadata`, checks quota, creates a core `MediaRequest`,
   auto-approves if allowed.
2. Subscriber guard on APPROVED → `GET /api/v1/book/lookup?term=hc:<id>`
   → `POST /api/v1/book` (root folder, profiles, `audiobookMonitored`,
   `searchForNewBook`) → stores Chaptarr IDs in `media.serviceId` and
   `media.externalServiceId`. These are existing generic columns; for
   movies and series they hold the Radarr/Sonarr server index and item ID.
   Media → PROCESSING. On error: request FAILED, admins notified.
3. `chaptarr-scan` job: PROCESSING with files → AVAILABLE and notify. It
   also imports Chaptarr's existing library as AVAILABLE `media` rows, so
   the hand-managed collection shows "Available" everywhere.
4. Core download tracking: optional later. The extension can feed
   Chaptarr's queue into the same `downloadStatus` shape.

## Fork workflow

- `develop` mirrors `upstream/develop`.
- `rayflix` is built on an upstream release tag. Commit 1 is
  `rayflix: core hooks` (every guard, slot and enum edit). Later commits
  only add files.
- To upgrade: `git rebase --onto vX.Y.Z <old-tag> rayflix`, fix any
  conflicts in commit 1, then `pnpm i18n:extract && pnpm build && pnpm test`.
  The TypeScript errors and the hook grep check point at anything missed.
- GitHub Actions builds `ghcr.io/rayos006/seerr:<upstream>-rayflix.<n>`.
  The homie-lab Flux ImagePolicy tracks that pattern; the init-container
  patcher is removed and its Plex rename moves into the hooks commit.

## Expected merge cost

About 25 hook sites. Nearly all are one-line guards at the top of a
function or render. Upstream rewriting one of those functions means
re-placing one line. The real risk is a **new** movie/tv ternary that
treats audiobooks as TV. Mitigations: the rename makes TypeScript flag
exhaustive spots; an integration test requests an audiobook end to end
(request → approve → mock Chaptarr → available) and must pass before an
image ships.

## Verify before building

- [ ] Chaptarr `POST /api/v1/book` body: no spec is served; test live.
- [ ] Hardcover GraphQL: search, filtering to books with an audiobook
      edition, trending/popular, genres, rate limit, token lifetime.
- [ ] `hardcoverBookId` present on Chaptarr library books (some return
      `gr:` foreign IDs).
- [ ] Core `/imageproxy` allow-list vs Hardcover/Audible cover hosts.
- [ ] Full list of movie/tv ternaries reachable with an audiobook
      `media`/`request` (audit `server/` and `src/` before writing hooks).
