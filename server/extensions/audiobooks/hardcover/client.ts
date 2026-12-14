/**
 * Hardcover GraphQL client (https://api.hardcover.app/v1/graphql).
 *
 * Every request goes through HardcoverCache; nothing here calls the API
 * directly. Budget per user action:
 *   search page        2 calls (search 24h + covers batch 7d)
 *   book detail        1 call  (cached 7d)
 *   trending           2 calls a day for all pages (cached 12h / 7d)
 *   popular / new      1 call per page (cached 24h)
 *
 * Every list only contains books with an audiobook edition: search filters
 * in Hardcover's index (has_audiobook), the rest filter in the GraphQL query.
 */
import path from 'node:path';

import { cacheKey, HardcoverCache } from './cache';
import { registerHardcoverCache } from './cacheStore';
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
  discover: 24 * 3600,
} as const;

/** Trending ids fetched per day; audiobooks among them are paged locally. */
const TRENDING_POOL = 100;

/** GraphQL `where` condition: the book has at least one audiobook edition. */
const HAS_AUDIOBOOK = `editions: { reading_format_id: { _eq: ${READING_FORMAT_AUDIOBOOK} } }`;

/** Day-granular date range ending today, so cache keys hold for a day. */
const dayRange = (today: Date, days: number) => ({
  from: new Date(today.getTime() - days * 86_400_000)
    .toISOString()
    .slice(0, 10),
  to: today.toISOString().slice(0, 10),
});

const pageOf = <T>(all: T[], page: number, perPage: number) => ({
  page,
  totalResults: all.length,
  totalPages: Math.max(1, Math.ceil(all.length / perPage)),
  results: all.slice((page - 1) * perPage, page * perPage),
});

/** For open-ended lists: allow another page while full pages come back. */
const openPage = <T>(results: T[], page: number, perPage: number) => ({
  page,
  totalResults: (page - 1) * perPage + results.length,
  totalPages: results.length < perPage ? page : page + 1,
  results,
});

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
  image?: RawImage | null;
  language_id?: number | null;
  publisher?: { name?: string } | null;
  contributions?: RawContribution[];
}
interface RawImage {
  url?: string;
  width?: number | null;
  height?: number | null;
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

/** Editions compared by pickEdition (most popular first). */
const EDITION_CANDIDATES = 10;
const LANGUAGE_ENGLISH = 1;

const SUMMARY_FIELDS = `
  id title subtitle release_year rating users_count
  image { url }
  contributions { author { name } contribution }
  book_series { position series { id name } }
  audiobook: editions(
    where: { reading_format_id: { _eq: ${READING_FORMAT_AUDIOBOOK} } }
    order_by: { users_count: desc }
    limit: ${EDITION_CANDIDATES}
  ) { id asin language_id image { url width height } }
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
    limit: ${EDITION_CANDIDATES}
  ) {
    id asin audio_seconds release_date language_id
    image { url width height }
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

const isGoodCover = (image?: RawImage | null): boolean => {
  if (!image?.url) return false;
  const { width, height } = image;
  if (!width || !height) return true; // unknown size: give it a chance
  const ratio = width / height;
  return Math.min(width, height) >= 300 && ratio > 0.8 && ratio < 1.25;
};

/**
 * Pick the audiobook edition to show: English (or unknown language) first,
 * then a real square cover (Hardcover often has 98px thumbnails), then an
 * Audible ASIN, then popularity (input order).
 */
export const pickEdition = <E extends RawEdition>(
  editions?: E[]
): E | undefined => {
  const score = (e: E) =>
    (e.language_id == null || e.language_id === LANGUAGE_ENGLISH ? 100 : 0) +
    (isGoodCover(e.image) ? 50 : 0) +
    (e.asin ? 10 : 0);
  return (editions ?? [])
    .map((e, i) => ({ e, s: score(e) - i * 0.01 }))
    .sort((a, b) => b.s - a.s)[0]?.e;
};

/** Square audiobook cover when one exists, else the book cover. */
const coverOf = (b: RawBook, edition?: RawEdition): string | undefined => {
  if (isGoodCover(edition?.image)) return edition!.image!.url;
  const english = (b.audiobook ?? []).find(
    (e) =>
      (e.language_id == null || e.language_id === LANGUAGE_ENGLISH) &&
      isGoodCover(e.image)
  );
  return (
    english?.image?.url ?? edition?.image?.url ?? b.image?.url ?? undefined
  );
};

const summaryFromBook = (b: RawBook): HardcoverBookSummary => {
  const edition = pickEdition(b.audiobook);
  return {
    id: b.id,
    title: b.title,
    subtitle: b.subtitle ?? undefined,
    authors: authorsOf(b.contributions),
    releaseYear: b.release_year ?? undefined,
    rating: b.rating ?? undefined,
    coverUrl: coverOf(b, edition),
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
  audiobook: (() => {
    const edition = pickEdition(b.audiobook);
    if (!edition) return undefined;
    // Fill gaps (runtime, narrators, ASIN) from other English editions.
    const english = (b.audiobook ?? []).filter(
      (e) => e.language_id == null || e.language_id === LANGUAGE_ENGLISH
    );
    const main = audiobookFromEdition(edition);
    return {
      ...main,
      durationSeconds:
        main.durationSeconds ??
        english.find((e) => e.audio_seconds)?.audio_seconds ??
        undefined,
      narrators: main.narrators.length
        ? main.narrators
        : (english
            .map((e) => narratorsOf(e.contributions))
            .find((n) => n.length) ?? []),
      asin: main.asin ?? english.find((e) => e.asin)?.asin ?? undefined,
      coverUrl: coverOf(b, edition),
    };
  })(),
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

  /**
   * Search books that have an audiobook edition. The filter runs in
   * Hardcover's search index, so pages are full and totals are accurate.
   * One cached call per page.
   */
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
        search(query: $q, query_type: "Book", per_page: $perPage, page: $page,
               filter_by: "has_audiobook:true") { results }
      }`,
      { q, page, perPage },
      TTL.search
    );
    const found = data.search.results.found ?? 0;
    // Index and edition data can briefly disagree; never show a non-audiobook.
    const hits = data.search.results.hits
      .map((h) => summaryFromSearch(h.document))
      .filter((b) => b.hasAudiobook);

    // The index only has the print cover; swap in the audiobook edition's
    // (square, English) cover with one batch call. Best effort.
    const covers = await this.getAudiobooks(hits.map((b) => b.id)).catch(
      () => [] as HardcoverBookSummary[]
    );
    const coverById = new Map(covers.map((b) => [b.id, b.coverUrl]));

    return {
      page,
      totalResults: found,
      totalPages: Math.ceil(found / perPage),
      results: hits.map((b) => ({
        ...b,
        coverUrl: coverById.get(b.id) ?? b.coverUrl,
      })),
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

  /**
   * Summaries for many books in one call, returned in the order given.
   * Books without an audiobook edition are dropped by the query itself.
   */
  public async getAudiobooks(ids: number[]): Promise<HardcoverBookSummary[]> {
    if (ids.length === 0) return [];
    const sorted = [...new Set(ids)].sort((a, b) => a - b);
    const data = await this.query<{ books: RawBook[] }>(
      `query Books($ids: [Int!]!) {
        books(where: { id: { _in: $ids }, ${HAS_AUDIOBOOK} }) { ${SUMMARY_FIELDS} }
      }`,
      { ids: sorted },
      TTL.book
    );
    const byId = new Map(data.books.map((b) => [b.id, summaryFromBook(b)]));
    return ids
      .map((id) => byId.get(id))
      .filter((b): b is HardcoverBookSummary => !!b);
  }

  /**
   * Audiobooks among the books trending over the last 30 days. The top 100
   * trending ids are fetched and filtered once a day (2 calls),
   * then paged in memory, so every page is full of audiobooks.
   */
  public async trendingAudiobooks(
    page = 1,
    perPage = 20,
    today = new Date()
  ): Promise<HardcoverPage<HardcoverBookSummary>> {
    const { from, to } = dayRange(today, 30);
    const data = await this.query<{ books_trending: { ids: number[] } }>(
      `query Trending($from: date!, $to: date!, $limit: Int!) {
        books_trending(from: $from, to: $to, limit: $limit, offset: 0) { ids }
      }`,
      { from, to, limit: TRENDING_POOL },
      TTL.trending
    );
    const all = await this.getAudiobooks(data.books_trending.ids);
    return pageOf(all, page, perPage);
  }

  /** Most-read books that have an audiobook edition. 1 cached call per page. */
  public async popularAudiobooks(
    page = 1,
    perPage = 20
  ): Promise<HardcoverPage<HardcoverBookSummary>> {
    const data = await this.query<{ books: RawBook[] }>(
      `query Popular($limit: Int!, $offset: Int!) {
        books(where: { ${HAS_AUDIOBOOK} }, order_by: { users_count: desc },
              limit: $limit, offset: $offset) { ${SUMMARY_FIELDS} }
      }`,
      { limit: perPage, offset: (page - 1) * perPage },
      TTL.discover
    );
    return openPage(data.books.map(summaryFromBook), page, perPage);
  }

  /**
   * Books released in the last 180 days that have an audiobook edition,
   * most-read first. 1 cached call per page.
   */
  public async newAudiobooks(
    page = 1,
    perPage = 20,
    today = new Date()
  ): Promise<HardcoverPage<HardcoverBookSummary>> {
    const { from, to } = dayRange(today, 180);
    const data = await this.query<{ books: RawBook[] }>(
      `query NewAudiobooks($from: date!, $to: date!, $limit: Int!, $offset: Int!) {
        books(
          where: { release_date: { _gte: $from, _lte: $to }, ${HAS_AUDIOBOOK} }
          order_by: { users_count: desc }, limit: $limit, offset: $offset
        ) { ${SUMMARY_FIELDS} }
      }`,
      { from, to, limit: perPage, offset: (page - 1) * perPage },
      TTL.discover
    );
    return openPage(data.books.map(summaryFromBook), page, perPage);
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
    const token = process.env.HARDCOVER_API_TOKEN?.trim();
    if (!token) {
      throw new HardcoverError('HARDCOVER_API_TOKEN is not set');
    }
    const dir = process.env.CONFIG_DIRECTORY
      ? `${process.env.CONFIG_DIRECTORY}/cache/hardcover`
      : path.join(__dirname, '../../../../config/cache/hardcover');
    const cache = new HardcoverCache({ dir });
    registerHardcoverCache(cache);
    instance = new HardcoverClient({ token, cache });
  }
  return instance;
};
