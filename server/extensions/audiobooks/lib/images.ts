import ImageProxy from '@server/lib/imageproxy';

/**
 * Audiobook covers go through Seerr's own image cache (config/cache/images),
 * like TMDB/TVDB posters: fetched once, then served from disk.
 * Only these hosts are proxied.
 */
export const COVER_HOSTS: Record<string, string> = {
  hardcover: 'https://assets.hardcover.app',
  amazon: 'https://m.media-amazon.com',
  goodreads: 'https://i.gr-assets.com',
};

const proxies = new Map<string, ImageProxy>();

export const coverProxy = (host: string): ImageProxy | undefined => {
  const baseUrl = COVER_HOSTS[host];
  if (!baseUrl) return undefined;
  let proxy = proxies.get(host);
  if (!proxy) {
    proxy = new ImageProxy(`audiobook-${host}`, baseUrl, {
      rateLimitOptions: { maxRequests: 20, maxRPS: 50 },
      maxCacheSize: 512 * 1024 * 1024,
    });
    proxies.set(host, proxy);
  }
  return proxy;
};

/** Path segments allowed through the proxy (no traversal, no URLs). */
export const isSafeCoverPath = (segments: string[]): boolean =>
  segments.length > 0 &&
  segments.every((s) => s !== '.' && s !== '..' && /^[\w.+-]+$/.test(s));
