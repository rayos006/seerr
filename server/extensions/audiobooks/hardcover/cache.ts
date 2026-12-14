/**
 * Response cache and call budget for the Hardcover API.
 *
 * Hardcover allows 5,000 API calls per day per token. Every call goes through
 * `HardcoverCache.fetch`, which:
 *  - serves fresh entries from memory, then from disk (survives restarts),
 *  - shares one in-flight call between identical concurrent requests,
 *  - enforces a persisted daily budget and a per-minute rate,
 *  - falls back to a stale entry when the budget is spent or the API fails.
 */
import { createHash } from 'node:crypto';
import { promises as fs, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import logger from '@server/logger';

export class HardcoverBudgetExceededError extends Error {
  constructor(limit: number) {
    super(`Hardcover daily API budget of ${limit} calls is spent`);
    this.name = 'HardcoverBudgetExceededError';
  }
}

export interface HardcoverCacheOptions {
  /** Directory for cached responses and the budget counter. */
  dir: string;
  /** Hard stop for calls per UTC day. Hardcover's own limit is 5,000. */
  dailyLimit?: number;
  /** Maximum calls in any rolling 60 seconds. */
  perMinute?: number;
  /** In-memory entries kept in front of the disk cache. */
  memoryEntries?: number;
  /** Clock, injectable for tests. */
  now?: () => number;
  /** Sleep, injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

interface Entry<T> {
  storedAt: number;
  expiresAt: number;
  data: T;
}

interface Budget {
  date: string;
  count: number;
}

const BUDGET_FILE = '_budget.json';

export const cacheKey = (...parts: unknown[]): string =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex');

export class HardcoverCache {
  private readonly dir: string;
  private readonly dailyLimit: number;
  private readonly perMinute: number;
  private readonly memoryEntries: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  private readonly memory = new Map<string, Entry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private recentCalls: number[] = [];
  private hits = 0;
  private misses = 0;
  private budget?: Budget;

  constructor(options: HardcoverCacheOptions) {
    this.dir = options.dir;
    this.dailyLimit = options.dailyLimit ?? 4500;
    this.perMinute = options.perMinute ?? 50;
    this.memoryEntries = options.memoryEntries ?? 500;
    this.now = options.now ?? Date.now;
    this.sleep =
      options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /**
   * Return the cached value for `key` if it is fresh, otherwise call `loader`
   * (counted against the budget) and cache its result for `ttlSeconds`.
   */
  public async fetch<T>(
    key: string,
    ttlSeconds: number,
    loader: () => Promise<T>
  ): Promise<T> {
    const cached = await this.read<T>(key);
    if (cached && cached.expiresAt > this.now()) {
      this.hits++;
      return cached.data;
    }
    this.misses++;

    const pending = this.inflight.get(key);
    if (pending) {
      return pending as Promise<T>;
    }

    const call = this.load(key, ttlSeconds, loader, cached).finally(() =>
      this.inflight.delete(key)
    );
    this.inflight.set(key, call);
    return call;
  }

  /** Calls made today (UTC) and the configured limit. */
  public async usage(): Promise<{
    date: string;
    count: number;
    limit: number;
  }> {
    const budget = await this.loadBudget();
    return { ...budget, limit: this.dailyLimit };
  }

  /** Hit/miss counts and stored entries, for Settings -> Jobs & Cache. */
  public stats(): {
    hits: number;
    misses: number;
    keys: number;
    ksize: number;
    vsize: number;
  } {
    let keys = 0;
    let vsize = 0;
    try {
      for (const file of readdirSync(this.dir)) {
        if (file === BUDGET_FILE || !file.endsWith('.json')) continue;
        keys++;
        vsize += statSync(path.join(this.dir, file)).size;
      }
    } catch {
      // no cache directory yet
    }
    return {
      hits: this.hits,
      misses: this.misses,
      keys,
      ksize: keys * 64,
      vsize,
    };
  }

  /**
   * Drop every cached response (memory and disk). The daily call count is
   * kept, so flushing never resets the budget.
   */
  public async flush(): Promise<void> {
    this.memory.clear();
    this.hits = 0;
    this.misses = 0;
    let files: string[] = [];
    try {
      files = await fs.readdir(this.dir);
    } catch {
      return;
    }
    await Promise.all(
      files
        .filter((f) => f !== BUDGET_FILE && f.endsWith('.json'))
        .map((f) => fs.unlink(path.join(this.dir, f)).catch(() => undefined))
    );
  }

  /** Delete disk entries stored more than `maxAgeDays` ago. */
  public async prune(maxAgeDays: number): Promise<number> {
    const cutoff = this.now() - maxAgeDays * 86_400_000;
    let removed = 0;
    let files: string[];
    try {
      files = await fs.readdir(this.dir);
    } catch {
      return 0;
    }
    for (const file of files) {
      if (file === BUDGET_FILE || !file.endsWith('.json')) continue;
      const full = path.join(this.dir, file);
      try {
        const entry = JSON.parse(
          await fs.readFile(full, 'utf8')
        ) as Entry<unknown>;
        if (entry.storedAt < cutoff) {
          await fs.unlink(full);
          removed++;
        }
      } catch {
        await fs.unlink(full).catch(() => undefined);
        removed++;
      }
    }
    return removed;
  }

  private async load<T>(
    key: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
    stale?: Entry<T>
  ): Promise<T> {
    const budget = await this.loadBudget();
    if (budget.count >= this.dailyLimit) {
      if (stale) {
        logger.warn('Hardcover budget spent; serving stale cache', {
          label: 'Hardcover',
          count: budget.count,
        });
        return stale.data;
      }
      throw new HardcoverBudgetExceededError(this.dailyLimit);
    }

    await this.waitForRateSlot();
    await this.countCall();

    try {
      const data = await loader();
      await this.write(key, {
        storedAt: this.now(),
        expiresAt: this.now() + ttlSeconds * 1000,
        data,
      });
      return data;
    } catch (e) {
      if (stale) {
        logger.warn('Hardcover request failed; serving stale cache', {
          label: 'Hardcover',
          errorMessage: (e as Error).message,
        });
        return stale.data;
      }
      throw e;
    }
  }

  private async waitForRateSlot(): Promise<void> {
    for (;;) {
      const windowStart = this.now() - 60_000;
      this.recentCalls = this.recentCalls.filter((t) => t > windowStart);
      if (this.recentCalls.length < this.perMinute) {
        this.recentCalls.push(this.now());
        return;
      }
      await this.sleep(this.recentCalls[0] - windowStart + 10);
    }
  }

  private today(): string {
    return new Date(this.now()).toISOString().slice(0, 10);
  }

  private async loadBudget(): Promise<Budget> {
    const today = this.today();
    if (!this.budget) {
      try {
        this.budget = JSON.parse(
          await fs.readFile(path.join(this.dir, BUDGET_FILE), 'utf8')
        ) as Budget;
      } catch {
        this.budget = { date: today, count: 0 };
      }
    }
    if (this.budget.date !== today) {
      this.budget = { date: today, count: 0 };
    }
    return this.budget;
  }

  private async countCall(): Promise<void> {
    const budget = await this.loadBudget();
    budget.count++;
    if (budget.count === Math.floor(this.dailyLimit * 0.8)) {
      logger.warn('Hardcover API usage at 80% of daily budget', {
        label: 'Hardcover',
        count: budget.count,
        limit: this.dailyLimit,
      });
    }
    await this.atomicWrite(BUDGET_FILE, budget);
  }

  private async read<T>(key: string): Promise<Entry<T> | undefined> {
    const mem = this.memory.get(key) as Entry<T> | undefined;
    if (mem) {
      // Refresh LRU position.
      this.memory.delete(key);
      this.memory.set(key, mem);
      return mem;
    }
    try {
      const entry = JSON.parse(
        await fs.readFile(path.join(this.dir, `${key}.json`), 'utf8')
      ) as Entry<T>;
      this.remember(key, entry);
      return entry;
    } catch {
      return undefined;
    }
  }

  private async write<T>(key: string, entry: Entry<T>): Promise<void> {
    this.remember(key, entry);
    try {
      await this.atomicWrite(`${key}.json`, entry);
    } catch (e) {
      logger.warn('Failed to write Hardcover cache entry', {
        label: 'Hardcover',
        errorMessage: (e as Error).message,
      });
    }
  }

  private remember(key: string, entry: Entry<unknown>): void {
    this.memory.delete(key);
    this.memory.set(key, entry);
    while (this.memory.size > this.memoryEntries) {
      const oldest = this.memory.keys().next().value as string;
      this.memory.delete(oldest);
    }
  }

  private async atomicWrite(file: string, value: unknown): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    const target = path.join(this.dir, file);
    const tmp = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(value));
    await fs.rename(tmp, target);
  }
}
