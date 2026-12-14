/** Normalised Hardcover data used by the audiobook extension. */

export interface HardcoverBookSummary {
  /** Hardcover book id. Stored in `media.tmdbId` for audiobook media. */
  id: number;
  title: string;
  subtitle?: string;
  authors: string[];
  releaseYear?: number;
  rating?: number;
  /** Prefers the audiobook edition's (square) cover. */
  coverUrl?: string;
  hasAudiobook: boolean;
  usersCount: number;
  seriesNames: string[];
}

export interface HardcoverAudiobookEdition {
  editionId: number;
  asin?: string;
  durationSeconds?: number;
  narrators: string[];
  publisher?: string;
  releaseDate?: string;
  coverUrl?: string;
}

export interface HardcoverSeriesPosition {
  id: number;
  name: string;
  position?: number;
}

export interface HardcoverBookDetail extends HardcoverBookSummary {
  slug?: string;
  description?: string;
  genres: string[];
  series: HardcoverSeriesPosition[];
  /** Most popular audiobook edition, if any. */
  audiobook?: HardcoverAudiobookEdition;
}

export interface HardcoverPage<T> {
  page: number;
  totalResults: number;
  totalPages: number;
  results: T[];
}
