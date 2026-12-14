/**
 * End to end: request -> approve -> Chaptarr -> scan -> available, against
 * the in-memory test DB with Hardcover and Chaptarr mocked.
 */
import assert from 'node:assert/strict';
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test';

import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import {
  DuplicateMediaRequestError,
  MediaRequest,
  RequestPermissionError,
} from '@server/entity/MediaRequest';
import { User } from '@server/entity/User';
import ChaptarrAPI from '@server/extensions/audiobooks/chaptarr/client';
import type {
  ChaptarrAuthor,
  ChaptarrBook,
} from '@server/extensions/audiobooks/chaptarr/types';
import { AudiobookMetadata } from '@server/extensions/audiobooks/entity/AudiobookMetadata';
import { HardcoverClient } from '@server/extensions/audiobooks/hardcover/client';
import type { HardcoverBookDetail } from '@server/extensions/audiobooks/hardcover/types';
import { chaptarrScanner } from '@server/extensions/audiobooks/lib/scan';
import { settleChaptarrSends } from '@server/extensions/audiobooks/lib/sendToChaptarr';
import notificationManager, { Notification } from '@server/lib/notifications';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';

process.env.HARDCOVER_API_TOKEN ??= 'test';

const detail = (id: number, audiobook = true): HardcoverBookDetail => ({
  id,
  title: `Book ${id}`,
  authors: ['Andy Weir'],
  hasAudiobook: audiobook,
  usersCount: 1,
  seriesNames: [],
  genres: [],
  series: [],
  coverUrl: `https://assets.hardcover.app/${id}.jpg`,
  audiobook: audiobook
    ? { editionId: id * 10, narrators: ['Ray Porter'], asin: 'B0TEST' }
    : undefined,
});

mock.method(HardcoverClient.prototype, 'getBook', async (id: number) =>
  detail(id, id !== 404)
);
const sent = mock.method(
  notificationManager,
  'sendNotification',
  () => undefined
).mock;
const chaptarrRequest = mock.method(
  ChaptarrAPI.prototype,
  'requestAudiobook',
  async (hardcoverId: number) => ({
    kind: 'added' as const,
    bookId: hardcoverId + 5000,
    authorId: 7,
    titleSlug: `book-${hardcoverId}`,
  })
).mock;

const eventually = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail('condition not reached');
};

const mediaFor = (hardcoverId: number) =>
  getRepository(Media).findOneOrFail({
    where: { tmdbId: hardcoverId, mediaType: MediaType.AUDIOBOOK },
  });

const requestAs = (user: User, hardcoverId: number) =>
  MediaRequest.request(
    { mediaId: hardcoverId, mediaType: MediaType.AUDIOBOOK, is4k: false },
    user
  );

setupTestDb();

describe('audiobook requests', () => {
  let admin: User;
  let requester: User;

  before(() => {
    getSettings().chaptarr = [
      {
        id: 0,
        name: 'Chaptarr',
        hostname: 'chaptarr.test',
        port: 8789,
        apiKey: 'test',
        useSsl: false,
        qualityProfileId: 2,
        metadataProfileId: 1,
        rootFolderPath: '/audiobooks',
        searchOnAdd: false,
        isDefault: true,
        syncEnabled: true,
      },
    ];
  });

  // Hand-offs run after the request is saved; finish them before the DB reset.
  afterEach(() => settleChaptarrSends());

  beforeEach(async () => {
    sent.resetCalls();
    chaptarrRequest.resetCalls();
    admin = await getRepository(User).findOneOrFail({
      where: { email: 'admin@seerr.dev' },
    });
    requester = await getRepository(User).save(
      new User({
        email: `reader${Date.now()}@test`,
        permissions: Permission.REQUEST,
        avatar: '',
      })
    );
  });

  it('auto-approves for admins and sends the book to Chaptarr', async () => {
    const request = await requestAs(admin, 1001);
    assert.equal(request.status, MediaRequestStatus.APPROVED);
    assert.equal(request.type, MediaType.AUDIOBOOK);

    await eventually(
      async () => (await mediaFor(1001)).externalServiceId === 6001
    );
    const media = await mediaFor(1001);
    assert.equal(media.status, MediaStatus.PROCESSING);
    assert.equal(media.serviceId, 0);
    assert.equal(media.externalServiceSlug, 'book-1001');
    assert.equal(chaptarrRequest.calls[0].arguments[0], 1001);

    const meta = await getRepository(AudiobookMetadata).findOneOrFail({
      where: { hardcoverId: 1001 },
    });
    assert.deepEqual(meta.narrators, ['Ray Porter']);
    assert.equal(meta.chaptarrBookId, 6001);
  });

  it('keeps user requests pending until approved, then sends them', async () => {
    const request = await requestAs(requester, 1002);
    assert.equal(request.status, MediaRequestStatus.PENDING);
    assert.equal((await mediaFor(1002)).status, MediaStatus.PENDING);
    assert.equal(chaptarrRequest.callCount(), 0);
    // Core sends notifications without awaiting them.
    await eventually(async () =>
      sent.calls.some(
        (c) =>
          c.arguments[0] === Notification.MEDIA_PENDING &&
          (c.arguments[1] as { event: string }).event ===
            'New Audiobook Request'
      )
    );

    await assert.rejects(requestAs(admin, 1002), DuplicateMediaRequestError);

    request.status = MediaRequestStatus.APPROVED;
    await getRepository(MediaRequest).save(request);
    await eventually(async () => chaptarrRequest.callCount() === 1);
    await eventually(
      async () => (await mediaFor(1002)).status === MediaStatus.PROCESSING
    );
  });

  it('rejects books without an audiobook edition', async () => {
    await assert.rejects(requestAs(admin, 404), RequestPermissionError);
  });

  it('scan marks finished downloads available and imports the library', async () => {
    await requestAs(admin, 1003);
    await eventually(
      async () => (await mediaFor(1003)).status === MediaStatus.PROCESSING
    );
    sent.resetCalls();

    const book = (id: number, hc: string | null): ChaptarrBook => ({
      id,
      title: `Chaptarr ${id}`,
      authorId: 7,
      foreignBookId: hc ?? `gr:${id}`,
      hardcoverBookId: hc,
      titleSlug: `slug-${id}`,
      statistics: { bookFileCount: 1 },
    });
    const getAuthors = mock.method(
      ChaptarrAPI.prototype,
      'getAuthors',
      async (): Promise<ChaptarrAuthor[]> => [
        {
          id: 7,
          authorName: 'Andy Weir',
          foreignAuthorId: 'hc:1',
          statistics: { bookFileCount: 3 },
        },
      ]
    );
    const getBooks = mock.method(
      ChaptarrAPI.prototype,
      'getBooksByAuthor',
      async () => [
        book(6003, 'hc:1003'), // the request above, now downloaded
        book(7001, 'hc:2001'), // hand-managed library book
        book(7002, null), // no Hardcover id: skipped
        { ...book(7003, 'hc:2002'), statistics: { bookFileCount: 0 } },
      ]
    );

    const imported = new Date('2026-12-14T04:33:13Z');
    const getFileDates = mock.method(
      ChaptarrAPI.prototype,
      'getFileDates',
      async () =>
        new Map([
          [6003, imported],
          [7001, new Date('2025-03-12T10:00:00Z')],
        ])
    );

    const result = await chaptarrScanner.run();
    getAuthors.mock.restore();
    getBooks.mock.restore();
    getFileDates.mock.restore();

    assert.deepEqual(result, {
      owned: 3,
      created: 1,
      madeAvailable: 1,
      skippedNoHardcoverId: 1,
    });

    assert.equal((await mediaFor(1003)).status, MediaStatus.AVAILABLE);
    // "Added" is Chaptarr's import time, not the scan time.
    assert.equal(
      new Date((await mediaFor(1003)).mediaAddedAt).getTime(),
      imported.getTime()
    );
    const request = await getRepository(MediaRequest).findOneOrFail({
      where: { media: { tmdbId: 1003 } },
      relations: { media: true },
    });
    assert.equal(request.status, MediaRequestStatus.COMPLETED);
    await eventually(async () =>
      sent.calls.some(
        (c) =>
          c.arguments[0] === Notification.MEDIA_AVAILABLE &&
          (c.arguments[1] as { event: string }).event ===
            'Audiobook Now Available'
      )
    );

    const library = await mediaFor(2001);
    assert.equal(library.status, MediaStatus.AVAILABLE);
    const meta = await getRepository(AudiobookMetadata).findOneOrFail({
      where: { hardcoverId: 2001 },
    });
    assert.equal(meta.title, 'Chaptarr 7001');
    assert.deepEqual(meta.authors, ['Andy Weir']);

    // Requested book keeps its Hardcover metadata.
    const requested = await getRepository(AudiobookMetadata).findOneOrFail({
      where: { hardcoverId: 1003 },
    });
    assert.equal(requested.title, 'Book 1003');
  });
});
