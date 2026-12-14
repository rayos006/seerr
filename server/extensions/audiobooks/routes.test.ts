import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';

import { MediaStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import ChaptarrAPI from '@server/extensions/audiobooks/chaptarr/client';
import { HardcoverBudgetExceededError } from '@server/extensions/audiobooks/hardcover/cache';
import { HardcoverClient } from '@server/extensions/audiobooks/hardcover/client';
import { upsertMetadata } from '@server/extensions/audiobooks/lib/metadata';
import audiobookRoutes from '@server/extensions/audiobooks/routes';
import { getSettings } from '@server/lib/settings';
import { checkUser } from '@server/middleware/auth';
import authRoutes from '@server/routes/auth';
import { setupTestDb } from '@server/test/db';
import type { Express } from 'express';
import express from 'express';
import session from 'express-session';
import request from 'supertest';

process.env.HARDCOVER_API_TOKEN ??= 'test';

const summary = (id: number) => ({
  id,
  title: `Book ${id}`,
  authors: ['A'],
  hasAudiobook: true,
  usersCount: 1,
  seriesNames: [],
});

const searchMock = mock.method(
  HardcoverClient.prototype,
  'searchAudiobooks',
  async () => ({
    page: 1,
    totalPages: 1,
    totalResults: 2,
    results: [summary(1), summary(2)],
  })
).mock;
mock.method(HardcoverClient.prototype, 'trendingAudiobooks', async () => ({
  page: 1,
  totalPages: 1,
  totalResults: 1,
  results: [summary(3)],
}));
const getBookMock = mock.method(
  HardcoverClient.prototype,
  'getBook',
  async (id: number) => ({
    ...summary(id),
    genres: [],
    series: [],
    audiobook: { editionId: 1, narrators: ['N'] },
  })
).mock;

// Tests share the real config path: never write settings.json from a test.
mock.method(getSettings(), 'save', async () => undefined);

let app: Express;

const createApp = () => {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: 'test', resave: false, saveUninitialized: false }));
  app.use(checkUser);
  app.use('/auth', authRoutes);
  app.use('/audiobook', audiobookRoutes);
  app.use(
    (
      err: { status?: number; message?: string },
      _req: express.Request,
      res: express.Response,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      _next: express.NextFunction
    ) => res.status(err.status ?? 500).json({ message: err.message })
  );
  return app;
};

const loginAs = async (email: string) => {
  const settings = getSettings();
  const prior = settings.main.localLogin;
  settings.main.localLogin = true;
  try {
    const agent = request.agent(app);
    const res = await agent
      .post('/auth/local')
      .send({ email, password: 'test1234' });
    assert.equal(res.status, 200);
    return agent;
  } finally {
    settings.main.localLogin = prior;
  }
};

setupTestDb();

describe('/api/v1/audiobook routes', () => {
  before(() => {
    app = createApp();
  });
  beforeEach(() => {
    searchMock.resetCalls();
    getBookMock.resetCalls();
    getSettings().chaptarr = [];
  });

  it('requires a login', async () => {
    const res = await request(app).get('/audiobook/search?query=dune');
    assert.equal(res.status, 403);
  });

  it('searches with local status attached, ignoring short queries', async () => {
    const media = await getRepository(Media).save(
      new Media({
        tmdbId: 2,
        mediaType: MediaType.AUDIOBOOK,
        status: MediaStatus.AVAILABLE,
      })
    );
    const agent = await loginAs('demo@seerr.dev');

    const short = await agent.get('/audiobook/search?query=du');
    assert.equal(short.body.results.length, 0);
    assert.equal(searchMock.callCount(), 0, 'no Hardcover call under 3 chars');

    const res = await agent.get('/audiobook/search?query=dune');
    assert.equal(res.status, 200);
    assert.equal(res.body.results[0].mediaType, 'audiobook');
    assert.equal(res.body.results[0].mediaInfo, undefined);
    assert.equal(res.body.results[1].mediaInfo.id, media.id);
    assert.equal(res.body.results[1].mediaInfo.status, MediaStatus.AVAILABLE);
  });

  it('serves discover lists and rejects unknown ones', async () => {
    const agent = await loginAs('demo@seerr.dev');
    const res = await agent.get('/audiobook/discover/trending');
    assert.equal(res.body.results[0].id, 3);
    assert.equal((await agent.get('/audiobook/discover/bogus')).status, 404);
  });

  it('answers 503 with a friendly message when the budget is spent', async () => {
    searchMock.mockImplementationOnce(async () => {
      throw new HardcoverBudgetExceededError(4500);
    });
    const agent = await loginAs('demo@seerr.dev');
    const res = await agent.get('/audiobook/search?query=dune');
    assert.equal(res.status, 503);
    assert.match(res.body.message, /daily Hardcover limit/);
  });

  it('falls back to the local snapshot when Hardcover fails', async () => {
    const media = await getRepository(Media).save(
      new Media({ tmdbId: 77, mediaType: MediaType.AUDIOBOOK, status: 5 })
    );
    await upsertMetadata(media, {
      hardcoverId: 77,
      title: 'Local Title',
      authors: ['Local Author'],
      narrators: ['Local Narrator'],
    });
    getBookMock.mockImplementationOnce(async () => {
      throw new Error('down');
    });
    const agent = await loginAs('demo@seerr.dev');

    const detail = await agent.get('/audiobook/77');
    assert.equal(detail.status, 200);
    assert.equal(detail.body.title, 'Local Title');
    assert.equal(detail.body.partial, true);
    assert.deepEqual(detail.body.audiobook.narrators, ['Local Narrator']);

    const sum = await agent.get('/audiobook/77/summary');
    assert.equal(sum.body.title, 'Local Title');
    assert.equal(sum.body.mediaInfo.id, media.id);
    assert.equal(getBookMock.callCount(), 1, 'summary never calls Hardcover');
  });

  it('keeps Chaptarr settings admin-only and saves a default server', async () => {
    const user = await loginAs('demo@seerr.dev');
    assert.equal((await user.get('/audiobook/settings/chaptarr')).status, 403);

    const admin = await loginAs('admin@seerr.dev');
    const created = await admin.post('/audiobook/settings/chaptarr').send({
      name: 'Chaptarr',
      hostname: 'chaptarr.test',
      port: 8789,
      apiKey: 'k',
      qualityProfileId: 2,
      metadataProfileId: 1,
      rootFolderPath: '/audiobooks',
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.isDefault, true, 'first server becomes default');
    assert.equal(getSettings().chaptarr.length, 1);

    const refused = async () => {
      throw new Error('refused');
    };
    const stubs = (
      [
        'getSystemStatus',
        'getQualityProfiles',
        'getMetadataProfiles',
        'getRootFolders',
      ] as const
    ).map((name) => mock.method(ChaptarrAPI.prototype, name, refused));
    const failed = await admin
      .post('/audiobook/settings/chaptarr/test')
      .send({ hostname: 'nope', port: 1, apiKey: 'k' });
    stubs.forEach((s) => s.mock.restore());
    assert.equal(failed.status, 500);
  });
});
