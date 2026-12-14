import useSettings from '@app/hooks/useSettings';

const HOSTS: Record<string, string> = {
  'assets.hardcover.app': 'hardcover',
  'm.media-amazon.com': 'amazon',
  'i.gr-assets.com': 'goodreads',
};

/**
 * Cover URL to load: through Seerr's image cache (like TMDB posters) when
 * "Cache Images" is on, else straight from the source.
 */
const useCoverSrc = (src?: string | null): string | undefined => {
  const { currentSettings } = useSettings();
  if (!src) return undefined;
  if (!currentSettings.cacheImages) return src;
  try {
    const url = new URL(src);
    const host = HOSTS[url.hostname];
    return host ? `/api/v1/audiobook/image/${host}${url.pathname}` : src;
  } catch {
    return src;
  }
};

export default useCoverSrc;
