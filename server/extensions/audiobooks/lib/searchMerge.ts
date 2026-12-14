import type { User } from '@server/entity/User';
import { getHardcoverClient } from '@server/extensions/audiobooks/hardcover/client';
import logger from '@server/logger';

interface SearchBody {
  page: number;
  totalPages: number;
  totalResults: number;
  results: unknown[];
}

/** Audiobooks per search page, mixed in after every two TMDB results. */
const PER_PAGE = 10;
const EVERY = 2;

/**
 * Mixes Hardcover audiobook matches into a Seerr search page so they show
 * in the main results grid. Best effort: on any Hardcover problem (budget,
 * outage, no token) the TMDB page is returned unchanged.
 */
export const withAudiobooks = async (
  body: SearchBody,
  query: string,
  user?: User
): Promise<SearchBody> => {
  if (query.trim().length < 3) return body;
  try {
    // Lazy: routes.ts imports the Hardcover client and entities.
    const { withMediaInfo } =
      await import('@server/extensions/audiobooks/routes');
    const page = await getHardcoverClient().searchAudiobooks(
      query,
      body.page,
      PER_PAGE
    );
    if (page.results.length === 0) return body;
    const books = (await withMediaInfo(user, page)).results;

    const mixed: unknown[] = [];
    let b = 0;
    body.results.forEach((r, i) => {
      mixed.push(r);
      if ((i + 1) % EVERY === 0 && b < books.length) mixed.push(books[b++]);
    });
    mixed.push(...books.slice(b));

    return {
      ...body,
      totalPages: Math.max(body.totalPages, page.totalPages),
      totalResults: body.totalResults + page.totalResults,
      results: mixed,
    };
  } catch (e) {
    logger.debug('Audiobooks left out of search', {
      label: 'Audiobooks',
      errorMessage: (e as Error).message,
    });
    return body;
  }
};
