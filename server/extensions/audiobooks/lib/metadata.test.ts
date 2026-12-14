import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { mainSeries } from '@server/extensions/audiobooks/lib/metadata';

describe('mainSeries', () => {
  it('picks the main series from noisy Chaptarr labels', () => {
    assert.deepEqual(
      mainSeries([
        'Harry Potter Korean Split-Volume Paperback #1, Part 1 of 2, 1, Part 2 of 2',
        'Harry Potter Persian/Farsi Split-Volume Edition #1',
        'Harry Potter #1',
      ]),
      { name: 'Harry Potter', position: 1 }
    );
    assert.deepEqual(
      mainSeries(['Dune #1, 1, part 1 of 3, 1, part 1/2', 'Dune Universe #14']),
      { name: 'Dune', position: 1 }
    );
    assert.deepEqual(mainSeries(['Reidverse']), undefined);
    assert.deepEqual(mainSeries([]), undefined);
  });
});

describe('usableCover', () => {
  it('upsizes Goodreads thumbnails and drops placeholders', async () => {
    const { usableCover } =
      await import('@server/extensions/audiobooks/lib/metadata');
    assert.equal(
      usableCover(
        'https://i.gr-assets.com/books/1463776859l/30242131._SX50_.jpg'
      ),
      'https://i.gr-assets.com/books/1463776859l/30242131.jpg'
    );
    assert.equal(
      usableCover('https://s.gr-assets.com/assets/nophoto/book/50x75-1b9.png'),
      null
    );
    const amazon =
      'https://m.media-amazon.com/images/I/51EE5+l2z0L._SL500_.jpg';
    assert.equal(usableCover(amazon), amazon);
    assert.equal(usableCover(undefined), null);
  });
});

describe('Plex title matching', () => {
  it('ignores series suffixes, "&" and subtitles', async () => {
    const { normalizeTitle, matchAlbum } =
      await import('@server/extensions/audiobooks/lib/plex');
    assert.equal(
      normalizeTitle('Harry Potter and the Goblet of Fire, Book 4'),
      normalizeTitle('Harry Potter and the Goblet of Fire')
    );
    assert.equal(
      normalizeTitle('Daisy Jones & The Six'),
      normalizeTitle('Daisy Jones and the Six (Unabridged)')
    );
    const album = (title: string, parentTitle: string) => ({
      ratingKey: title,
      title,
      parentTitle,
    });
    const albums = new Map([
      [
        'x',
        [
          album(
            'How to Talk So Kids Will Listen & Listen So Kids Will Talk',
            'Adele Faber'
          ),
        ],
      ],
    ]);
    assert.equal(
      matchAlbum(
        albums,
        'How to Talk So Kids Will Listen  Listen So Kids Will Talk',
        ['Adele Faber']
      )?.parentTitle,
      'Adele Faber'
    );
    assert.equal(
      matchAlbum(albums, 'Something Else Entirely', ['Adele Faber']),
      undefined
    );
  });
});
