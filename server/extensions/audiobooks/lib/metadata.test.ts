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
