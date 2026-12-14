import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  coverProxy,
  isSafeCoverPath,
} from '@server/extensions/audiobooks/lib/images';

describe('cover image proxy', () => {
  it('only proxies known hosts', () => {
    assert.ok(coverProxy('hardcover'));
    assert.ok(coverProxy('amazon'));
    assert.equal(coverProxy('evil.example'), undefined);
  });

  it('rejects traversal and URLs in the path', () => {
    assert.ok(isSafeCoverPath(['images', 'I', '51EE5+l2z0L._SL500_.jpg']));
    assert.ok(isSafeCoverPath(['book', '428506', 'fb325ea1-196d.jpg']));
    assert.equal(isSafeCoverPath(['..', 'etc', 'passwd']), false);
    assert.equal(isSafeCoverPath(['http:', 'evil.example']), false);
    assert.equal(isSafeCoverPath([]), false);
  });
});
