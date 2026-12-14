import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  HardcoverBudgetExceededError,
  HardcoverCache,
} from '@server/extensions/audiobooks/hardcover/cache';

describe('HardcoverCache', () => {
  let dir: string;
  let clock: number;
  const now = () => clock;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'hardcover-cache-'));
    clock = Date.parse('2026-12-13T12:00:00Z');
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const counter = () => {
    let calls = 0;
    const loader = async () => ({ value: ++calls });
    return { loader, calls: () => calls };
  };

  it('reports stats and flushes entries but keeps the daily count', async () => {
    const cache = new HardcoverCache({ dir, now });
    const { loader, calls } = counter();
    await cache.fetch('a', 60, loader);
    await cache.fetch('a', 60, loader);
    await cache.fetch('b', 60, loader);
    assert.deepEqual(
      { ...cache.stats(), vsize: undefined },
      { hits: 1, misses: 2, keys: 2, ksize: 128, vsize: undefined }
    );

    await cache.flush();
    assert.equal(cache.stats().keys, 0);
    assert.equal((await cache.usage()).count, 2);
    await cache.fetch('a', 60, loader);
    assert.equal(calls(), 3);
  });

  it('serves a fresh entry without calling the API again', async () => {
    const cache = new HardcoverCache({ dir, now });
    const { loader, calls } = counter();

    assert.deepEqual(await cache.fetch('k', 60, loader), { value: 1 });
    assert.deepEqual(await cache.fetch('k', 60, loader), { value: 1 });
    assert.equal(calls(), 1);
  });

  it('persists entries to disk across instances (restarts)', async () => {
    const { loader, calls } = counter();
    await new HardcoverCache({ dir, now }).fetch('k', 60, loader);

    const restarted = new HardcoverCache({ dir, now });
    assert.deepEqual(await restarted.fetch('k', 60, loader), { value: 1 });
    assert.equal(calls(), 1);
  });

  it('refetches after the TTL expires', async () => {
    const cache = new HardcoverCache({ dir, now });
    const { loader, calls } = counter();

    await cache.fetch('k', 60, loader);
    clock += 61_000;
    assert.deepEqual(await cache.fetch('k', 60, loader), { value: 2 });
    assert.equal(calls(), 2);
  });

  it('shares one call between concurrent identical requests', async () => {
    const cache = new HardcoverCache({ dir, now });
    const { loader, calls } = counter();

    const results = await Promise.all(
      Array.from({ length: 5 }, () => cache.fetch('k', 60, loader))
    );
    assert.equal(calls(), 1);
    assert.ok(results.every((r) => r.value === 1));
  });

  it('counts calls and stops at the daily limit', async () => {
    const cache = new HardcoverCache({ dir, now, dailyLimit: 2 });
    const { loader } = counter();

    await cache.fetch('a', 60, loader);
    await cache.fetch('b', 60, loader);
    await assert.rejects(
      cache.fetch('c', 60, loader),
      HardcoverBudgetExceededError
    );
    assert.equal((await cache.usage()).count, 2);
  });

  it('persists the budget across restarts and resets it the next UTC day', async () => {
    const { loader } = counter();
    await new HardcoverCache({ dir, now, dailyLimit: 1 }).fetch(
      'a',
      60,
      loader
    );

    const restarted = new HardcoverCache({ dir, now, dailyLimit: 1 });
    await assert.rejects(restarted.fetch('b', 60, loader));

    clock += 24 * 3600 * 1000;
    const nextDay = new HardcoverCache({ dir, now, dailyLimit: 1 });
    assert.deepEqual(await nextDay.fetch('b', 60, loader), { value: 2 });
  });

  it('serves stale data when the budget is spent', async () => {
    const cache = new HardcoverCache({ dir, now, dailyLimit: 1 });
    const { loader } = counter();

    await cache.fetch('k', 60, loader);
    clock += 61_000;
    assert.deepEqual(await cache.fetch('k', 60, loader), { value: 1 });
  });

  it('serves stale data when the API fails, and rethrows without it', async () => {
    const cache = new HardcoverCache({ dir, now });
    await cache.fetch('k', 60, async () => 'old');
    clock += 61_000;

    const failing = async (): Promise<string> => {
      throw new Error('boom');
    };
    assert.equal(await cache.fetch('k', 60, failing), 'old');
    await assert.rejects(cache.fetch('other', 60, failing), /boom/);
  });

  it('waits for a rate slot instead of exceeding the per-minute limit', async () => {
    const slept: number[] = [];
    const cache = new HardcoverCache({
      dir,
      now,
      perMinute: 2,
      sleep: async (ms) => {
        slept.push(ms);
        clock += ms;
      },
    });
    const { loader, calls } = counter();

    await cache.fetch('a', 60, loader);
    await cache.fetch('b', 60, loader);
    await cache.fetch('c', 60, loader);
    assert.equal(calls(), 3);
    assert.equal(slept.length, 1);
    assert.ok(slept[0] >= 60_000);
  });

  it('prunes old disk entries but keeps the budget file', async () => {
    const cache = new HardcoverCache({ dir, now });
    await cache.fetch('k', 60, async () => 1);
    clock += 31 * 86_400_000;

    assert.equal(await cache.prune(30), 1);
    assert.equal((await cache.usage()).count, 0); // new day, file still readable
  });
});
