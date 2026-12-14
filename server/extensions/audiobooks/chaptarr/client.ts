/**
 * Chaptarr API v1 client.
 *
 * Verified against Chaptarr 0.9.1000 (2026-12-13):
 *  - GET  /book/lookup?term=hc:<id>&mediaType=audiobook resolves a Hardcover
 *    book; `id` is set when Chaptarr already has it (catalogue entry).
 *  - PUT  /book/monitor {bookIds, monitored, mediaType:'audiobook'} toggles
 *    audiobook monitoring only (ebook monitoring untouched).
 *  - POST /book with an embedded author creates the author when needed.
 *    Author is added with new-item monitoring off so only requested books
 *    are ever monitored.
 */
import ExternalAPI from '@server/api/externalapi';

import type {
  ChaptarrAuthor,
  ChaptarrBook,
  ChaptarrProfile,
  ChaptarrQueueItem,
  ChaptarrRequestOutcome,
  ChaptarrRootFolder,
  ChaptarrSettings,
  ChaptarrSystemStatus,
} from './types';

export const hardcoverTerm = (hardcoverId: number) => `hc:${hardcoverId}`;

/** Hardcover id of a Chaptarr book, if it is linked to Hardcover. */
export const hardcoverIdOf = (book: ChaptarrBook): number | undefined => {
  for (const ref of [book.hardcoverBookId, book.foreignBookId]) {
    const m = typeof ref === 'string' ? /^hc:(\d+)$/.exec(ref) : null;
    if (m) return Number(m[1]);
  }
  return undefined;
};

export const hasFiles = (book: ChaptarrBook): boolean =>
  (book.statistics?.bookFileCount ?? 0) > 0;

export const chaptarrUrl = (s: ChaptarrSettings, path = '/api/v1'): string =>
  `${s.useSsl ? 'https' : 'http'}://${s.hostname}:${s.port}${s.baseUrl ?? ''}${path}`;

export interface AddAudiobookOptions {
  qualityProfileId: number;
  metadataProfileId: number;
  rootFolderPath: string;
  search: boolean;
}

class ChaptarrAPI extends ExternalAPI {
  constructor({ url, apiKey }: { url: string; apiKey: string }) {
    super(url, { apikey: apiKey }, { timeout: 30_000 });
  }

  public static fromSettings(settings: ChaptarrSettings): ChaptarrAPI {
    return new ChaptarrAPI({
      url: chaptarrUrl(settings),
      apiKey: settings.apiKey,
    });
  }

  public async getSystemStatus(): Promise<ChaptarrSystemStatus> {
    return (await this.axios.get<ChaptarrSystemStatus>('/system/status')).data;
  }

  public async getQualityProfiles(): Promise<ChaptarrProfile[]> {
    return (await this.axios.get<ChaptarrProfile[]>('/qualityprofile')).data;
  }

  public async getMetadataProfiles(): Promise<ChaptarrProfile[]> {
    return (await this.axios.get<ChaptarrProfile[]>('/metadataprofile')).data;
  }

  public async getRootFolders(): Promise<ChaptarrRootFolder[]> {
    return (await this.axios.get<ChaptarrRootFolder[]>('/rootfolder')).data;
  }

  public async getAuthors(): Promise<ChaptarrAuthor[]> {
    return (await this.axios.get<ChaptarrAuthor[]>('/author')).data;
  }

  public async getBook(id: number): Promise<ChaptarrBook> {
    return (await this.axios.get<ChaptarrBook>(`/book/${id}`)).data;
  }

  public async getBooksByAuthor(authorId: number): Promise<ChaptarrBook[]> {
    return (
      await this.axios.get<ChaptarrBook[]>('/book', { params: { authorId } })
    ).data;
  }

  /**
   * When each book's file was downloaded, by Chaptarr book id (earliest file
   * wins). Only files Chaptarr imported from a download count: books it
   * found already on disk (the existing library) carry the date of that bulk
   * scan, which says nothing about when they were added.
   * Pass an author for all their books in one call, or a single book.
   */
  public async getFileDates(
    params: { authorId: number } | { bookId: number }
  ): Promise<Map<number, Date>> {
    const files = (
      await this.axios.get<
        {
          bookId?: number;
          dateAdded?: string;
          matchProvenance?: { importDownloadId?: string } | null;
        }[]
      >('/bookfile', { params })
    ).data;
    const dates = new Map<number, Date>();
    for (const f of files) {
      if (!f.bookId || !f.dateAdded) continue;
      if (!f.matchProvenance?.importDownloadId) continue;
      const d = new Date(f.dateAdded);
      const prev = dates.get(f.bookId);
      if (!isNaN(d.getTime()) && (!prev || d < prev)) dates.set(f.bookId, d);
    }
    return dates;
  }

  public async getQueue(): Promise<ChaptarrQueueItem[]> {
    const res = await this.axios.get<{ records: ChaptarrQueueItem[] }>(
      '/queue',
      { params: { pageSize: 500, includeBook: false } }
    );
    return res.data.records ?? [];
  }

  /** Resolve a Hardcover book id to Chaptarr's view of it. */
  public async lookupHardcoverBook(
    hardcoverId: number
  ): Promise<ChaptarrBook | undefined> {
    const res = await this.axios.get<ChaptarrBook[]>('/book/lookup', {
      params: { term: hardcoverTerm(hardcoverId), mediaType: 'audiobook' },
    });
    const books = res.data ?? [];
    return books.find((b) => hardcoverIdOf(b) === hardcoverId) ?? books[0];
  }

  public async setAudiobookMonitored(
    bookIds: number[],
    monitored: boolean
  ): Promise<void> {
    await this.axios.put('/book/monitor', {
      bookIds,
      monitored,
      mediaType: 'audiobook',
    });
  }

  public async searchBooks(bookIds: number[]): Promise<void> {
    await this.axios.post('/command', { name: 'BookSearch', bookIds });
  }

  /** Add a looked-up book (and its author when new), monitored for audio. */
  public async addAudiobook(
    lookup: ChaptarrBook,
    options: AddAudiobookOptions
  ): Promise<ChaptarrBook> {
    const author: ChaptarrAuthor = {
      ...(lookup.author as ChaptarrAuthor),
      monitored: true,
      audiobookMonitored: true,
      // Only requested books get monitored; never the author's back catalogue.
      audiobookMonitorNewItems: 'none',
      audiobookMonitorFuture: false,
      audiobookQualityProfileId: options.qualityProfileId,
      audiobookMetadataProfileId: options.metadataProfileId,
      audiobookRootFolderPath: options.rootFolderPath,
      rootFolderPath: options.rootFolderPath,
      addOptions: { monitor: 'none', searchForMissingBooks: false },
    };
    const body: ChaptarrBook = {
      ...lookup,
      author,
      monitored: true,
      audiobookMonitored: true,
      mediaType: 'audiobook',
      addOptions: { searchForNewBook: options.search },
    };
    return (await this.axios.post<ChaptarrBook>('/book', body)).data;
  }

  /**
   * Make sure Chaptarr will fetch this audiobook:
   *  - already has files       -> nothing to do
   *  - in Chaptarr's catalogue -> monitor (+ search)
   *  - unknown                 -> add book (+ author) monitored (+ search)
   */
  public async requestAudiobook(
    hardcoverId: number,
    options: AddAudiobookOptions
  ): Promise<ChaptarrRequestOutcome> {
    const lookup = await this.lookupHardcoverBook(hardcoverId);
    if (!lookup) {
      throw new Error(
        `Chaptarr could not find Hardcover book ${hardcoverTerm(hardcoverId)}`
      );
    }

    if (lookup.id) {
      const book = await this.getBook(lookup.id);
      const authorId = book.authorId ?? 0;
      if (hasFiles(book)) {
        return {
          kind: 'available',
          bookId: lookup.id,
          authorId,
          titleSlug: book.titleSlug,
        };
      }
      await this.setAudiobookMonitored([lookup.id], true);
      if (options.search) {
        await this.searchBooks([lookup.id]);
      }
      return {
        kind: 'monitored',
        bookId: lookup.id,
        authorId,
        titleSlug: book.titleSlug,
      };
    }

    const added = await this.addAudiobook(lookup, options);
    if (!added.id) {
      throw new Error('Chaptarr did not return an id for the added book');
    }
    return {
      kind: 'added',
      bookId: added.id,
      authorId: added.authorId ?? 0,
      titleSlug: added.titleSlug ?? lookup.titleSlug,
    };
  }

  /** Remove a book entry without touching files on disk. */
  public async removeBook(bookId: number): Promise<void> {
    await this.axios.delete(`/book/${bookId}`, {
      params: { deleteFiles: false, addImportListExclusion: false },
    });
  }
}

export default ChaptarrAPI;
