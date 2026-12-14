/**
 * /api/v1/audiobook: mounted before the OpenAPI validator (see
 * server/index.ts hook), so these routes are not in seerr-api.yml.
 */
import { MediaType } from '@server/constants/media';
import Media from '@server/entity/Media';
import type { User } from '@server/entity/User';
import ChaptarrAPI from '@server/extensions/audiobooks/chaptarr/client';
import type { ChaptarrSettings } from '@server/extensions/audiobooks/chaptarr/types';
import { HardcoverBudgetExceededError } from '@server/extensions/audiobooks/hardcover/cache';
import { getHardcoverClient } from '@server/extensions/audiobooks/hardcover/client';
import type {
  HardcoverBookSummary,
  HardcoverPage,
} from '@server/extensions/audiobooks/hardcover/types';
import {
  coverProxy,
  isSafeCoverPath,
} from '@server/extensions/audiobooks/lib/images';
import { getMetadata } from '@server/extensions/audiobooks/lib/metadata';
import { plexampUrl } from '@server/extensions/audiobooks/lib/plex';
import { chaptarrScanner } from '@server/extensions/audiobooks/lib/scan';
import {
  chaptarrBookUrl,
  getChaptarrServers,
} from '@server/extensions/audiobooks/lib/settings';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { isAuthenticated } from '@server/middleware/auth';
import type { NextFunction, Response } from 'express';
import { Router } from 'express';

const router = Router();

const MIN_QUERY = 3;
const DISCOVER_LISTS = ['trending', 'popular', 'new'] as const;
type DiscoverList = (typeof DISCOVER_LISTS)[number];

const pageParam = (v: unknown) => Math.max(1, Math.min(50, Number(v) || 1));

const fail = (next: NextFunction, e: unknown, what: string) => {
  const err = e as Error;
  logger.warn(`Audiobook ${what} failed`, {
    label: 'Audiobooks',
    errorMessage: err.message,
  });
  return next({
    status: err instanceof HardcoverBudgetExceededError ? 503 : 500,
    message:
      err instanceof HardcoverBudgetExceededError
        ? 'Audiobook search is resting until tomorrow (daily Hardcover limit reached).'
        : `Unable to load audiobook ${what}.`,
  });
};

/** Attach local status (requested / available) to each result. */
export const withMediaInfo = async (
  user: User | undefined,
  page: HardcoverPage<HardcoverBookSummary>
) => {
  const media = await Media.getRelatedMedia(
    user,
    page.results.map((r) => ({ tmdbId: r.id, mediaType: MediaType.AUDIOBOOK }))
  );
  return {
    page: page.page,
    totalPages: page.totalPages,
    totalResults: page.totalResults,
    results: page.results.map((r) => ({
      ...r,
      mediaType: MediaType.AUDIOBOOK,
      mediaInfo: media.find((m) => m.tmdbId === r.id),
    })),
  };
};

router.use(isAuthenticated());

/** Cached cover image: /api/v1/audiobook/image/<host>/<path>. */
router.get<{ host: string; path: string[] }>(
  '/image/:host/*path',
  async (req, res, next) => {
    if (!getSettings().main.cacheImages) {
      return next({ status: 404, message: 'Image caching is disabled.' });
    }
    const proxy = coverProxy(req.params.host);
    const segments = req.params.path.filter((p) => p !== '');
    if (!proxy || !isSafeCoverPath(segments)) {
      return next({ status: 400, message: 'Invalid image path.' });
    }
    try {
      const image = await proxy.getImage('/' + segments.join('/'));
      res.writeHead(200, {
        'Content-Type': `image/${image.meta.extension}`,
        'Content-Length': image.imageBuffer.length,
        'Cache-Control': `public, max-age=${image.meta.curRevalidate}`,
        'OS-Cache-Status': image.meta.cacheMiss ? 'MISS' : 'HIT',
      });
      res.end(image.imageBuffer);
    } catch (e) {
      logger.debug('Failed to proxy audiobook cover', {
        label: 'Audiobooks',
        errorMessage: (e as Error).message,
      });
      next({ status: 502, message: 'Failed to load cover.' });
    }
  }
);

router.get('/search', async (req, res, next) => {
  const query = String(req.query.query ?? '').trim();
  if (query.length < MIN_QUERY) {
    return res.json({ page: 1, totalPages: 0, totalResults: 0, results: [] });
  }
  try {
    const page = await getHardcoverClient().searchAudiobooks(
      query,
      pageParam(req.query.page)
    );
    return res.json(await withMediaInfo(req.user, page));
  } catch (e) {
    return fail(next, e, 'search');
  }
});

router.get<{ list: string }>('/discover/:list', async (req, res, next) => {
  const list = req.params.list as DiscoverList;
  if (!DISCOVER_LISTS.includes(list)) {
    return next({ status: 404, message: 'Unknown list.' });
  }
  try {
    const hc = getHardcoverClient();
    const page = pageParam(req.query.page);
    const result =
      list === 'trending'
        ? await hc.trendingAudiobooks(page)
        : list === 'popular'
          ? await hc.popularAudiobooks(page)
          : await hc.newAudiobooks(page);
    return res.json(await withMediaInfo(req.user, result));
  } catch (e) {
    return fail(next, e, 'list');
  }
});

/** Hardcover API usage today (admins). */
router.get(
  '/usage',
  isAuthenticated(Permission.ADMIN),
  async (_req, res, next) => {
    try {
      return res.json(await getHardcoverClient().usage());
    } catch (e) {
      return fail(next, e, 'usage');
    }
  }
);

// --- Chaptarr settings (admins) ---

const settingsRouter = Router();
settingsRouter.use(isAuthenticated(Permission.ADMIN));

const publicServer = (s: ChaptarrSettings) => s;

settingsRouter.get('/', (_req, res) =>
  res.json(getChaptarrServers().map(publicServer))
);

settingsRouter.post('/test', async (req, res, next) => {
  const body = req.body as Partial<ChaptarrSettings>;
  try {
    const api = ChaptarrAPI.fromSettings({
      ...(body as ChaptarrSettings),
      port: Number(body.port),
    });
    const [status, qualityProfiles, metadataProfiles, rootFolders] =
      await Promise.all([
        api.getSystemStatus(),
        api.getQualityProfiles(),
        api.getMetadataProfiles(),
        api.getRootFolders(),
      ]);
    return res.json({
      version: status.version,
      qualityProfiles,
      metadataProfiles,
      rootFolders: rootFolders.map((r) => ({
        id: r.id,
        path: r.path,
        freeSpace: r.freeSpace,
      })),
    });
  } catch (e) {
    logger.warn('Chaptarr connection test failed', {
      label: 'Audiobooks',
      errorMessage: (e as Error).message,
    });
    return next({ status: 500, message: 'Failed to connect to Chaptarr.' });
  }
});

const parseServer = (body: Partial<ChaptarrSettings>) => ({
  name: String(body.name ?? 'Chaptarr'),
  hostname: String(body.hostname ?? ''),
  port: Number(body.port ?? 8789),
  apiKey: String(body.apiKey ?? ''),
  useSsl: !!body.useSsl,
  baseUrl: body.baseUrl ? String(body.baseUrl) : undefined,
  qualityProfileId: Number(body.qualityProfileId),
  metadataProfileId: Number(body.metadataProfileId),
  rootFolderPath: String(body.rootFolderPath ?? ''),
  searchOnAdd: body.searchOnAdd !== false,
  isDefault: !!body.isDefault,
  externalUrl: body.externalUrl ? String(body.externalUrl) : undefined,
  syncEnabled: body.syncEnabled !== false,
});

const saveServers = async (servers: ChaptarrSettings[]) => {
  const settings = getSettings();
  // Exactly one default when any server exists.
  if (servers.length && !servers.some((s) => s.isDefault)) {
    servers[0].isDefault = true;
  }
  settings.chaptarr = servers;
  await settings.save();
};

settingsRouter.post('/', async (req, res, next) => {
  const server = parseServer(req.body);
  if (!server.hostname || !server.apiKey || !server.rootFolderPath) {
    return next({ status: 400, message: 'Missing required fields.' });
  }
  const servers = getChaptarrServers();
  const created: ChaptarrSettings = {
    ...server,
    id: servers.reduce((max, s) => Math.max(max, s.id + 1), 0),
  };
  if (created.isDefault) servers.forEach((s) => (s.isDefault = false));
  await saveServers([...servers, created]);
  return res.status(201).json(created);
});

settingsRouter.put<{ id: string }>('/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  const servers = getChaptarrServers();
  const index = servers.findIndex((s) => s.id === id);
  if (index < 0) return next({ status: 404, message: 'Server not found.' });
  const updated: ChaptarrSettings = { ...parseServer(req.body), id };
  if (updated.isDefault) servers.forEach((s) => (s.isDefault = false));
  servers[index] = updated;
  await saveServers(servers);
  return res.json(updated);
});

settingsRouter.delete<{ id: string }>('/:id', async (req, res) => {
  const id = Number(req.params.id);
  await saveServers(getChaptarrServers().filter((s) => s.id !== id));
  return res.status(204).send();
});

router.use('/settings/chaptarr', settingsRouter);

router.post(
  '/scan',
  isAuthenticated(Permission.ADMIN),
  async (_req, res: Response) => {
    const result = await chaptarrScanner.run();
    return res.json(result ?? { running: true });
  }
);

// --- Single audiobook ---

/**
 * Local data only (no Hardcover call): the snapshot plus status. Used by
 * request lists and cards.
 */
router.get<{ id: string }>('/:id/summary', async (req, res, next) => {
  const id = Number(req.params.id);
  const meta = await getMetadata(id);
  if (!meta) return next({ status: 404, message: 'Audiobook not found.' });
  const media = await Media.getMedia(id, MediaType.AUDIOBOOK);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { media: _media, ...snapshot } = meta;
  return res.json({ ...snapshot, id, mediaInfo: media });
});

/** Full detail: Hardcover (cached) plus local status and Chaptarr link. */
router.get<{ id: string }>('/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return next({ status: 404, message: 'Audiobook not found.' });
  }
  const media = await Media.getMedia(id, MediaType.AUDIOBOOK);
  const isAdmin = req.user?.hasPermission(Permission.MANAGE_REQUESTS);
  const server = getChaptarrServers().find((s) => s.id === media?.serviceId);
  const serviceUrl =
    isAdmin && server && media?.externalServiceSlug
      ? chaptarrBookUrl(server, media.externalServiceSlug)
      : undefined;

  try {
    const book = await getHardcoverClient().getBook(id);
    if (!book) return next({ status: 404, message: 'Audiobook not found.' });
    return res.json({
      ...book,
      mediaType: MediaType.AUDIOBOOK,
      mediaInfo: media,
      serviceUrl,
      plexampUrl: plexampUrl(media?.ratingKey),
    });
  } catch (e) {
    // Hardcover down or budget spent: fall back to the local snapshot.
    const meta = await getMetadata(id);
    if (!meta) return fail(next, e, 'details');
    return res.json({
      id,
      title: meta.title,
      subtitle: meta.subtitle ?? undefined,
      authors: meta.authors,
      releaseYear: meta.releaseYear ?? undefined,
      coverUrl: meta.coverUrl ?? undefined,
      hasAudiobook: true,
      usersCount: 0,
      seriesNames: meta.seriesName ? [meta.seriesName] : [],
      genres: [],
      series: [],
      audiobook: {
        editionId: 0,
        asin: meta.asin ?? undefined,
        durationSeconds: meta.durationSeconds ?? undefined,
        narrators: meta.narrators,
      },
      mediaType: MediaType.AUDIOBOOK,
      mediaInfo: media,
      serviceUrl,
      plexampUrl: plexampUrl(media?.ratingKey),
      partial: true,
    });
  }
});

export default router;
