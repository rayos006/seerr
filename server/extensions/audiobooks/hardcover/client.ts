/**
 * Hardcover GraphQL client (https://api.hardcover.app/v1/graphql).
 *
 * Every request goes through HardcoverCache; nothing here calls the API
 * directly. Budget per user action:
 *   search page        1 call  (cached 24h)
 *   book detail        1 call  (cached 7d)
 *   trending page      2 calls (ids + batch, cached 12h / 7d)
 */
import path from 'node:path';

import { cacheKey, HardcoverCache } from './cache';
import type {
  HardcoverAudiobookEdition,
  HardcoverBookDetail,
  HardcoverBookSummary,
  HardcoverPage,
} from './types';

const ENDPOINT = 'https://api.hardcover.app/v1/graphql';
const READING_FORMAT_AUDIOBOOK = 2;

const TTL = {
  search: 24 * 3600,
  book: 7 * 24 * 3600,
  trending: 12 * 3600,
} as const;

type FetchFn = typeof fetch;

export class HardcoverError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HardcoverError';
  }
}

// --- raw API shapes (only the fields we request) ---

interface RawContribution {
  author?: { name?: string };
  contribution?: string | null;
}
interface RawEdition {
  id: number;
  asin?: string | null;
  audio_seconds?: number | null;
  release_date?: string | null;
  image?: { url?: string } | null;
  publisher?: { name?: string } | null;
  contributions?: RawContribution[];
}
interface RawBook {
  id: number;
  title: string;
  subtitle?: string | null;
  slug?: string | null;
  description?: string | null;
  release_year?: number | null;
  rating?: number | null;
  users_count?: number | null;
  image?: { url?: string } | null;
  contributions?: RawContribution[];
  book_series?: {
    position?: number | null;
    series?: { id: number; name: string } | null;
  }[];
  cached_tags?: Record<string, { tag?: string }[]> | null;
  audiobook?: RawEdition[];
}
interface RawSearchDoc {
  id: string;
  title: string;
  subtitle?: string;
  author_names?: string[];
  release_year?: number;
  rating?: number;
  users_count?: number;
  has_audiobook?: boolean;
  series_names?: string[];
  image?: { url?: string };
}

const SUMMARY_FIELDS = `
  id title subtitle release_year rating users_count
  image { url }
  contributions { author { name } contribution }
  book_series { position series { id name } }
  audiobook: editions(
    where: { reading_format_id: { _eq: ${READING_FORMAT_AUDIOBOOK} } }
    order_by: { users_count: desc }
    limit: 1
  ) { id image { url } }
`;

const DETAIL_FIELDS = `
  id title subtitle slug description release_year rating users_count
  image { url }
  contributions { author { name } contribution }
  book_series { position series { id name } }
  cached_tags
  audiobook: editions(
    where: { reading_format_id: { _eq: ${READING_FORMAT_AUDIOBOOK} } }
    order_by: { users_count: desc }
    limit: 1
  ) {
    id asin audio_seconds release_date
    image { url }
    publisher { name }
    contributions { author { name } contribution }
  }
`;

const authorsOf = (contributions?: RawContribution[]): string[] =>
  (contributions ?? [])
    .filter((c) => !c.contribution || c.contribution === 'Author')
    .map((c) => c.author?.name)
    .filter((n): n is string => !!n);

const narratorsOf = (contributions?: RawContribution[]): string[] =>
  (contributions ?? [])
    .filter((c) => c.contribution === 'Narrator')
    .map((c) => c.author?.name)
    .filter((n): n is string => !!n);

const summaryFromBook = (b: RawBook): HardcoverBookSummary => {
  const edition = b.audiobook?.[0];
  return {
    id: b.id,
    title: b.title,
    subtitle: b.subtitle ?? undefined,
    authors: authorsOf(b.contributions),
    releaseYear: b.release_year ?? undefined,
    rating: b.rating ?? undefined,
    coverUrl: edition?.image?.url ?? b.image?.url ?? undefined,
    hasAudiobook: !!edition,
    usersCount: b.users_count ?? 0,
    seriesNames: (b.book_series ?? [])
      .map((s) => s.series?.name)
      .filter((n): n is string => !!n),
  };
};

const audiobookFromEdition = (e: RawEdition): HardcoverAudiobookEdition => ({
  editionId: e.id,
  asin: e.asin ?? undefined,
  durationSeconds: e.audio_seconds ?? undefined,
  narrators: narratorsOf(e.contributions),
  publisher: e.publisher?.name ?? undefined,
  releaseDate: e.release_date ?? undefined,
  coverUrl: e.image?.url ?? undefined,
});

const detailFromBook = (b: RawBook): HardcoverBookDetail => ({
  ...summaryFromBook(b),
  slug: b.slug ?? undefined,
  description: b.description ?? undefined,
  genres: (b.cached_tags?.Genre ?? [])
    .map((t) => t.tag)
    .filter((t): t is string => !!t)
    .slice(0, 8),
  series: (b.book_series ?? [])
    .filter((s) => s.series)
    .map((s) => ({
      id: s.series!.id,
      name: s.series!.name,
      position: s.position ?? undefined,
    })),
  audiobook: b.audiobook?.[0]
    ? audiobookFromEdition(b.audiobook[0])
    : undefined,
});

const summaryFromSearch = (d: RawSearchDoc): HardcoverBookSummary => ({
  id: Number(d.id),
  title: d.title,
  subtitle: d.subtitle || undefined,
  authors: d.author_names ?? [],
  releaseYear: d.release_year,
  rating: d.rating,
  coverUrl: d.image?.url,
  hasAudiobook: !!d.has_audiobook,
  usersCount: d.users_count ?? 0,
  seriesNames: d.series_names ?? [],
});

export interface HardcoverClientOptions {
  token: string;
  cache: HardcoverCache;
  fetch?: FetchFn;
}

export class HardcoverClient {
  private readonly token: string;
  private readonly cache: HardcoverCache;
  private readonly fetchFn: FetchFn;

  constructor(options: HardcoverClientOptions) {
    this.token = options.token.replace(/^Bearer\s+/i, '');
    this.cache = options.cache;
    this.fetchFn = options.fetch ?? fetch;
  }

  /** Search books with an audiobook edition. One cached call per page. */
  public async searchAudiobooks(
    query: string,
    page = 1,
    perPage = 20
  ): Promise<HardcoverPage<HardcoverBookSummary>> {
    const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
    const data = await this.query<{
      search: {
        results: { found: number; hits: { document: RawSearchDoc }[] };
      };
    }>(
      `query Search($q: String!, $page: Int!, $perPage: Int!) {
        search(query: $q, query_type: "Book", per_page: $perPage, page: $page) { results }
      }`,
      { q, page, perPage },
      TTL.search
    );
    const found = data.search.results.found ?? 0;
    return {
      page,
      totalResults: found,
      totalPages: Math.ceil(found / perPage),
      results: data.search.results.hits
        .map((h) => summaryFromSearch(h.document))
        .filter((b) => b.hasAudiobook),
    };
  }

  /** Full detail for one book, including its main audiobook edition. */
  public async getBook(id: number): Promise<HardcoverBookDetail | undefined> {
    const data = await this.query<{ books_by_pk: RawBook | null }>(
      `query Book($id: Int!) { books_by_pk(id: $id) { ${DETAIL_FIELDS} } }`,
      { id },
      TTL.book
    );
    return data.books_by_pk ? detailFromBook(data.books_by_pk) : undefined;
  }

  /** Summaries for many books in one call, returned in the order given. */
  public async getBooks(ids: number[]): Promise<HardcoverBookSummary[]> {
    if (ids.length === 0) return [];
    const sorted = [...new Set(ids)].sort((a, b) => a - b);
    const data = await this.query<{ books: RawBook[] }>(
      `query Books($ids: [Int!]!) { books(where: { id: { _in: $ids } }) { ${SUMMARY_FIELDS} } }`,
      { ids: sorted },
      TTL.book
    );
    const byId = new Map(data.books.map((b) => [b.id, summaryFromBook(b)]));
    return ids
      .map((id) => byId.get(id))
      .filter((b): b is HardcoverBookSummary => !!b);
  }

  /** Books trending over the last 30 days that have an audiobook edition. */
  public async trendingAudiobooks(
    page = 1,
    perPage = 20,
    today = new Date()
  ): Promise<HardcoverPage<HardcoverBookSummary>> {
    // Day granularity keeps the cache key stable for a whole day.
    const to = today.toISOString().slice(0, 10);
    const from = new Date(today.getTime() - 30 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const data = await this.query<{ books_trending: { ids: number[] } }>(
      `query Trending($from: date!, $to: date!, $limit: Int!, $offset: Int!) {
        books_trending(from: $from, to: $to, limit: $limit, offset: $offset) { ids }
      }`,
      { from, to, limit: perPage, offset: (page - 1) * perPage },
      TTL.trending
    );
    const books = await this.getBooks(data.books_trending.ids);
    return {
      page,
      // Trending has no total; allow paging while full pages come back.
      totalResults: (page - 1) * perPage + data.books_trending.ids.length,
      totalPages: data.books_trending.ids.length < perPage ? page : page + 1,
      results: books.filter((b) => b.hasAudiobook),
    };
  }

  public usage() {
    return this.cache.usage();
  }

  private async query<T>(
    query: string,
    variables: Record<string, unknown>,
    ttlSeconds: number
  ): Promise<T> {
    const key = cacheKey(query.replace(/\s+/g, ' '), variables);
    return this.cache.fetch(key, ttlSeconds, async () => {
      const res = await this.fetchFn(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: `Bearer ${this.token}`,
          'user-agent': 'rayflix-seerr',
        },
        body: JSON.stringify({ query, variables }),
      });
      if (!res.ok) {
        throw new HardcoverError(`Hardcover HTTP ${res.status}`);
      }
      const body = (await res.json()) as {
        data?: T;
        errors?: { message: string }[];
      };
      if (body.errors?.length) {
        throw new HardcoverError(body.errors.map((e) => e.message).join('; '));
      }
      if (!body.data) {
        throw new HardcoverError('Hardcover returned no data');
      }
      return body.data;
    });
  }
}

let instance: HardcoverClient | undefined;

/** Shared client configured from HARDCOVER_API_TOKEN and CONFIG_DIRECTORY. */
export const getHardcoverClient = (): HardcoverClient => {
  if (!instance) {
    const token = process.env.HARDCOVER_API_TOKEN;
    if (!token) {
      throw new HardcoverError('HARDCOVER_API_TOKEN is not set');
    }
    const dir = process.env.CONFIG_DIRECTORY
      ? `${process.env.CONFIG_DIRECTORY}/cache/hardcover`
      : path.join(__dirname, '../../../../config/cache/hardcover');
    instance = new HardcoverClient({
      token,
      cache: new HardcoverCache({ dir }),
    });
  }
  return instance;
};
