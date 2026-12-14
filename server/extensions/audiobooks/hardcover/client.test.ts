import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { HardcoverCache } from '@server/extensions/audiobooks/hardcover/cache';
import { HardcoverClient } from '@server/extensions/audiobooks/hardcover/client';

type Sent = { query: string; variables: Record<string, unknown> };

describe('HardcoverClient audiobook-only lists', () => {
  let dir: string;
  let sent: Sent[];
  let replies: unknown[];

  const client = () =>
    new HardcoverClient({
      token: 'test',
      cache: new HardcoverCache({ dir }),
      fetch: (async (_url: string, init: { body: string }) => {
        sent.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ data: replies.shift() }));
      }) as unknown as typeof fetch,
    });

  const book = (id: number, audiobook: boolean) => ({
    id,
    title: `Book ${id}`,
    contributions: [{ author: { name: 'A' }, contribution: null }],
    audiobook: audiobook ? [{ id: id * 10 }] : [],
  });

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'hardcover-client-'));
    sent = [];
    replies = [];
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('filters search in the index and drops stray non-audiobooks', async () => {
    replies.push({
      search: {
        results: {
          found: 2,
          hits: [
            { document: { id: '1', title: 'Yes', has_audiobook: true } },
            { document: { id: '2', title: 'No', has_audiobook: false } },
          ],
        },
      },
    });
    replies.push({
      books: [
        {
          ...book(1, true),
          audiobook: [
            {
              id: 11,
              language_id: 51,
              image: { url: 'de.jpg', width: 2400, height: 2400 },
            },
            {
              id: 12,
              language_id: 1,
              image: { url: 'thumb.jpg', width: 98, height: 98 },
            },
            {
              id: 13,
              language_id: 1,
              image: { url: 'en.jpg', width: 1024, height: 1024 },
            },
          ],
        },
      ],
    });
    const page = await client().searchAudiobooks('  Dungeon  Crawler ');

    assert.match(sent[0].query, /filter_by: "has_audiobook:true"/);
    assert.equal(sent[0].variables.q, 'dungeon crawler');
    assert.deepEqual(
      page.results.map((r) => r.id),
      [1]
    );
    // English, full-size, square audiobook cover wins over German/thumbnail.
    assert.equal(page.results[0].coverUrl, 'en.jpg');
  });

  it('filters trending in the query and pages the audiobooks locally', async () => {
    replies.push({ books_trending: { ids: [5, 4, 3, 2, 1] } });
    replies.push({ books: [book(1, true), book(3, true), book(5, true)] });
    const hc = client();

    const p1 = await hc.trendingAudiobooks(1, 2, new Date('2026-12-13'));
    const p2 = await hc.trendingAudiobooks(2, 2, new Date('2026-12-13'));

    assert.match(
      sent[1].query,
      /editions: \{ reading_format_id: \{ _eq: 2 \} \}/
    );
    assert.deepEqual(
      p1.results.map((r) => r.id),
      [5, 3] // trending order kept
    );
    assert.deepEqual(
      p2.results.map((r) => r.id),
      [1]
    );
    assert.equal(p1.totalPages, 2);
    assert.equal(sent.length, 2, 'page 2 is served from cache');
  });

  it('filters popular and new lists in the query', async () => {
    replies.push({ books: [book(1, true)] }, { books: [book(2, true)] });
    const hc = client();

    await hc.popularAudiobooks();
    await hc.newAudiobooks(1, 20, new Date('2026-12-13'));

    assert.match(sent[0].query, /reading_format_id: \{ _eq: 2 \}/);
    assert.match(sent[1].query, /reading_format_id: \{ _eq: 2 \}/);
    assert.deepEqual(sent[1].variables, {
      from: '2026-06-16',
      to: '2026-12-13',
      limit: 20,
      offset: 0,
    });
  });
});

describe('pickEdition', () => {
  it('prefers English, a real square cover, an ASIN, then popularity', async () => {
    const { pickEdition } =
      await import('@server/extensions/audiobooks/hardcover/client');
    const img = (w: number, h = w) => ({
      url: `${w}x${h}`,
      width: w,
      height: h,
    });
    assert.equal(
      pickEdition([
        { id: 1, language_id: 1, image: img(98) },
        { id: 2, language_id: 51, image: img(2400), asin: 'B0DE' },
        { id: 3, language_id: 1, image: img(1024) },
        { id: 4, language_id: 1, image: img(1024), asin: 'B0EN' },
      ])?.id,
      4
    );
    assert.equal(
      pickEdition([
        { id: 1, language_id: 185, image: img(1024, 1472) },
        { id: 2, language_id: null, image: img(500) },
      ])?.id,
      2
    );
    assert.equal(pickEdition([]), undefined);
  });
});
