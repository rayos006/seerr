import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

import type { AxiosInstance } from 'axios';

import ChaptarrAPI, {
  hardcoverIdOf,
} from '@server/extensions/audiobooks/chaptarr/client';
import type { ChaptarrBook } from '@server/extensions/audiobooks/chaptarr/types';

const OPTIONS = {
  qualityProfileId: 2,
  metadataProfileId: 1,
  rootFolderPath: '/audiobooks',
  search: true,
};

const build = () =>
  new ChaptarrAPI({ url: 'http://localhost:8789/api/v1', apiKey: 'test' });
const axiosOf = (api: ChaptarrAPI) =>
  (api as unknown as { axios: AxiosInstance }).axios;

const book = (over: Partial<ChaptarrBook> = {}): ChaptarrBook => ({
  title: 'Malibu Rising',
  foreignBookId: 'hc:432766',
  hardcoverBookId: 'hc:432766',
  author: { authorName: 'Taylor Jenkins Reid', foreignAuthorId: 'hc:171782' },
  ...over,
});

describe('hardcoverIdOf', () => {
  it('reads hardcoverBookId, then an hc: foreignBookId', () => {
    assert.equal(hardcoverIdOf(book()), 432766);
    assert.equal(
      hardcoverIdOf(book({ hardcoverBookId: null, foreignBookId: 'hc:5' })),
      5
    );
    assert.equal(
      hardcoverIdOf(book({ hardcoverBookId: null, foreignBookId: 'gr:9' })),
      undefined
    );
  });
});

describe('ChaptarrAPI.requestAudiobook', () => {
  afterEach(() => mock.restoreAll());

  it('does nothing when the book already has files', async () => {
    const api = build();
    const ax = axiosOf(api);
    mock.method(ax, 'get', async (url: string) =>
      url === '/book/lookup'
        ? { data: [book({ id: 813 })] }
        : {
            data: book({
              id: 813,
              authorId: 12,
              statistics: { bookFileCount: 3 },
            }),
          }
    );
    const put = mock.method(ax, 'put', async () => ({}));
    const post = mock.method(ax, 'post', async () => ({}));

    const out = await api.requestAudiobook(432766, OPTIONS);

    assert.deepEqual(out, {
      kind: 'available',
      bookId: 813,
      authorId: 12,
      titleSlug: undefined,
    });
    assert.equal(put.mock.callCount(), 0);
    assert.equal(post.mock.callCount(), 0);
  });

  it('monitors and searches an existing catalogue entry', async () => {
    const api = build();
    const ax = axiosOf(api);
    mock.method(ax, 'get', async (url: string) =>
      url === '/book/lookup'
        ? { data: [book({ id: 813 })] }
        : { data: book({ id: 813, authorId: 12 }) }
    );
    const put = mock.method(ax, 'put', async () => ({}));
    const post = mock.method(ax, 'post', async () => ({}));

    const out = await api.requestAudiobook(432766, OPTIONS);

    assert.deepEqual(out, {
      kind: 'monitored',
      bookId: 813,
      authorId: 12,
      titleSlug: undefined,
    });
    assert.deepEqual(put.mock.calls[0].arguments, [
      '/book/monitor',
      { bookIds: [813], monitored: true, mediaType: 'audiobook' },
    ]);
    assert.deepEqual(post.mock.calls[0].arguments, [
      '/command',
      { name: 'BookSearch', bookIds: [813] },
    ]);
  });

  it('skips the search when searchOnAdd is off', async () => {
    const api = build();
    const ax = axiosOf(api);
    mock.method(ax, 'get', async (url: string) =>
      url === '/book/lookup'
        ? { data: [book({ id: 813 })] }
        : { data: book({ id: 813, authorId: 12 }) }
    );
    mock.method(ax, 'put', async () => ({}));
    const post = mock.method(ax, 'post', async () => ({}));

    await api.requestAudiobook(432766, { ...OPTIONS, search: false });
    assert.equal(post.mock.callCount(), 0);
  });

  it('adds an unknown book with its author, never monitoring the back catalogue', async () => {
    const api = build();
    const ax = axiosOf(api);
    mock.method(ax, 'get', async () => ({
      data: [
        book({ foreignBookId: 'hc:175280', hardcoverBookId: 'hc:175280' }),
      ],
    }));
    const post = mock.method(ax, 'post', async () => ({
      data: { id: 32256, authorId: 114 },
    }));

    const out = await api.requestAudiobook(175280, OPTIONS);

    assert.deepEqual(out, {
      kind: 'added',
      bookId: 32256,
      authorId: 114,
      titleSlug: undefined,
    });
    const [url, body] = post.mock.calls[0].arguments as [string, ChaptarrBook];
    assert.equal(url, '/book');
    assert.equal(body.audiobookMonitored, true);
    assert.equal(body.mediaType, 'audiobook');
    assert.deepEqual(body.addOptions, { searchForNewBook: true });
    assert.equal(body.author?.audiobookMonitorNewItems, 'none');
    assert.deepEqual(body.author?.addOptions, {
      monitor: 'none',
      searchForMissingBooks: false,
    });
    assert.equal(body.author?.audiobookRootFolderPath, '/audiobooks');
  });

  it('prefers the lookup result whose Hardcover id matches', async () => {
    const api = build();
    const ax = axiosOf(api);
    mock.method(ax, 'get', async (url: string) =>
      url === '/book/lookup'
        ? {
            data: [
              book({ id: 1, foreignBookId: 'gr:1', hardcoverBookId: null }),
              book({ id: 813 }),
            ],
          }
        : {
            data: book({
              id: 813,
              authorId: 12,
              statistics: { bookFileCount: 1 },
            }),
          }
    );

    const out = await api.requestAudiobook(432766, OPTIONS);
    assert.equal(out.bookId, 813);
  });

  it('throws when Chaptarr cannot resolve the book', async () => {
    const api = build();
    mock.method(axiosOf(api), 'get', async () => ({ data: [] }));
    await assert.rejects(api.requestAudiobook(1, OPTIONS), /hc:1/);
  });
});

describe('ChaptarrAPI.getFileDates', () => {
  it('only dates files that came from a download', async () => {
    const api = new ChaptarrAPI({
      url: 'http://chaptarr.test/api/v1',
      apiKey: 'k',
    });
    const get = mock.method(
      (api as unknown as { axios: { get: () => unknown } }).axios,
      'get',
      async () => ({
        data: [
          { bookId: 1, dateAdded: '2026-12-13T23:10:01Z', matchProvenance: {} },
          {
            bookId: 2,
            dateAdded: '2026-12-14T04:33:13Z',
            matchProvenance: { importDownloadId: 'EEE6' },
          },
        ],
      })
    );
    const dates = await api.getFileDates({ authorId: 1 });
    get.mock.restore();
    assert.deepEqual([...dates.keys()], [2]);
    assert.equal(dates.get(2)?.toISOString(), '2026-12-14T04:33:13.000Z');
  });
});
