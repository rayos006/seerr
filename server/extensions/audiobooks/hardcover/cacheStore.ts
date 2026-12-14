import type { HardcoverCache } from '@server/extensions/audiobooks/hardcover/cache';
import type { CacheStats, CacheStore } from '@server/lib/cache';
import cacheManager from '@server/lib/cache';
import logger from '@server/logger';

/**
 * Shows the Hardcover cache in Settings -> Jobs & Cache like Seerr's other
 * API caches. Entries stay in HardcoverCache (disk-backed, budget-aware);
 * this adapter only reports stats and handles "Flush".
 */
class HardcoverCacheStore implements CacheStore {
  constructor(private readonly cache: HardcoverCache) {}

  public get<T>(): T | undefined {
    return undefined;
  }
  public set(): boolean {
    return false;
  }
  public del(): number {
    return 0;
  }
  public getTtl(): number | undefined {
    return undefined;
  }
  public getStats(): CacheStats {
    return this.cache.stats();
  }
  public flushAll(): void {
    this.cache.flush().catch((e: Error) =>
      logger.warn('Failed to flush Hardcover cache', {
        label: 'Hardcover',
        errorMessage: e.message,
      })
    );
  }
}

export const registerHardcoverCache = (cache: HardcoverCache): void => {
  cacheManager.getCache('hardcover').data = new HardcoverCacheStore(cache);
};
