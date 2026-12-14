# Rayflix core hooks

Every edit to upstream Seerr files is a one-line guard, slot or enum/list
entry marked `// rayflix-hook: <name>` (`# rayflix-hook:` in YAML). All
logic lives in `server/extensions/audiobooks` and `src/extensions/audiobooks`.

`rayflix/hooks.txt` lists every hook as `<file> <name>`.
`rayflix/check-hooks.sh` fails if one is missing. Run it after every rebase
onto a new upstream release, together with `pnpm typecheck` (the
`MediaType.AUDIOBOOK` enum value makes TypeScript flag new movie/tv-only
code) and `pnpm test` (`server/extensions/audiobooks/request.test.ts` runs
the whole request → Chaptarr → available flow).

## Server

| Hook | Where | What |
|---|---|---|
| media-type | `constants/media.ts` | `MediaType.AUDIOBOOK = 'audiobook'` |
| settings-* | `lib/settings/index.ts` | `chaptarr: ChaptarrSettings[]` field, default `[]`, accessor |
| job-id, job-default | `lib/settings/index.ts` | `'chaptarr-scan'` job, every 15 minutes |
| entities | `datasource.ts` | `...audiobookEntities` (`audiobook_metadata` table) |
| routes | `index.ts` | `/api/v1/audiobook` mounted before the OpenAPI validator |
| jobs | `index.ts` | `startAudiobookJobs()` after `startJobs()` |
| create-request | `entity/MediaRequest.ts` | audiobook requests delegate to the extension (inside core's locks) |
| request-notification | `entity/MediaRequest.ts` | audiobook notification payloads built by the extension |
| send-insert, send-update | `subscriber/MediaRequestSubscriber.ts` | approved audiobook requests go to Chaptarr |
| notify-available | `subscriber/MediaRequestSubscriber.ts` | "Audiobook Now Available" on completion |
| decline-single-item | `subscriber/MediaRequestSubscriber.ts` | declining resets status like a movie |
| complete-single-item | `subscriber/MediaSubscriber.ts` | AVAILABLE media completes the request like a movie |
| availability-skip | `lib/availabilitySync.ts` | Plex/Radarr/Sonarr sync never touches audiobooks |
| request-filter | `routes/request.ts` | `?mediaType=audiobook` on the request list |
| request-list-* | `routes/request.ts` | audiobooks skip Radarr/Sonarr profile lookups |
| notification-label, notification-service | `lib/notifications/agents/{email,webpush}.ts` | "Audiobook" / "Chaptarr" wording |
| widened-media-type | `interfaces/api/{discover,blocklist}Interfaces.ts` | type widened to accept the new enum value |
| openapi-* | `seerr-api.yml` | `audiobook` in the `/request` mediaType enums |
| import | several | the import line each hook needs |

Audiobook media rows store the **Hardcover book id in `media.tmdbId`**
(lookups are keyed on `(tmdbId, mediaType)`, so no core migration is
needed) and Chaptarr's server id, book id and slug in `serviceId`,
`externalServiceId` and `externalServiceSlug`.

## Frontend

| Hook | Where | What |
|---|---|---|
| search-merge | `server/routes/search.ts` | Hardcover matches mixed into `/api/v1/search` results (one per two TMDB results; skipped for `tmdb:`-style id searches) |
| audiobook-card | `Common/ListView` | audiobook items in a results grid render `AudiobookResultCard` |
| discover-types, discover-defaults | `server/constants/discover.ts` | built-in slider types `AUDIOBOOK_TRENDING`/`AUDIOBOOK_NEW` (values 1000+, so upstream additions never collide), created at the bottom (order 1000+) |
| discover-sliders | `Discover/index.tsx` | renders those slider types |
| discover-edit-titles | `Discover/DiscoverSliderEdit` | their names in the Discover editor |
| request-card | `RecentRequestsSlider`, `UserProfile` | audiobook requests render `AudiobookRequest` cards |
| request-row, request-filter-* | `RequestList/index.tsx` | audiobook rows, "Audiobooks" type filter |
| recently-added | `RecentlyAddedSlider` | audiobook media render `AudiobookMediaCard` |
| settings-services | `Settings/SettingsServices.tsx` | Chaptarr section |
| sidebar-link, mobile-link, menu-message | `Layout/Sidebar`, `Layout/MobileMenu` | "Audiobooks" nav entry (`/discover/audiobooks`) |
| hardcover-cache | `lib/cache.ts` | "Hardcover API" in Settings -> Jobs & Cache (stats + flush; entries stay on disk, the daily count survives a flush) |
| plex-product | `src/utils/plex.ts` | Plex sign-in shows "Rayflix" (product and device name) instead of Seerr; replaces the old init-container patcher |
| download-status | `server/entity/Media.ts` | audiobook `downloadStatus` from Chaptarr's queue, so badges show Processing + progress like movies |
| tailwind-content | `tailwind.config.js` | scan `src/extensions` for classes |
| tmdb-type | ListView, PlexWatchlistSlider, RequestBlock, RequestCard, RequestItem, UserProfile | `tmdbType()` narrows props that only ever get movies/series |

`src/i18n/locale/en.json` gains one generated key
(`components.Layout.Sidebar.browseaudiobooks`) and one changed default
(`components.Layout.SearchInput.searchPlaceholder`: "Search for Media"); re-run `pnpm i18n:extract`
after a rebase instead of resolving conflicts in it by hand. Extension UI
text is plain English so it never touches the translation files.
