import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { plexampUrl } from '@server/extensions/audiobooks/lib/plex';

describe('plexampUrl', () => {
  it('links the album by server and key, so unmatched albums open', () => {
    assert.strictEqual(
      plexampUrl('56340', 'abc123'),
      'https://listen.plex.tv/album/56340?source=abc123&key=%2Flibrary%2Fmetadata%2F56340'
    );
  });

  it('is undefined until the book is linked to Plex', () => {
    assert.strictEqual(plexampUrl(undefined, 'abc123'), undefined);
    assert.strictEqual(plexampUrl('56340', ''), undefined);
  });
});
