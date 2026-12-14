import type Media from '@server/entity/Media';
import type {
  HardcoverBookDetail,
  HardcoverBookSummary,
} from '@server/extensions/audiobooks/hardcover/types';

export type AudiobookResult = HardcoverBookSummary & {
  mediaType: 'audiobook';
  mediaInfo?: Media;
};

export interface AudiobookResultsPage {
  page: number;
  totalPages: number;
  totalResults: number;
  results: AudiobookResult[];
}

export type AudiobookDetail = HardcoverBookDetail & {
  mediaType: 'audiobook';
  mediaInfo?: Media;
  /** Chaptarr link, admins only. */
  serviceUrl?: string;
  /** Opens the book in Plexamp (phones). */
  plexampUrl?: string;
  /** Served from the local snapshot because Hardcover was unavailable. */
  partial?: boolean;
};

/** Local snapshot (no Hardcover call): request lists and cards. */
export interface AudiobookSummary {
  id: number;
  hardcoverId: number;
  title: string;
  subtitle?: string | null;
  authors: string[];
  narrators: string[];
  coverUrl?: string | null;
  durationSeconds?: number | null;
  seriesName?: string | null;
  seriesPosition?: number | null;
  releaseYear?: number | null;
  mediaInfo?: Media;
}

export const formatDuration = (seconds?: number | null): string | undefined => {
  if (!seconds) return undefined;
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h ? `${h} hr ${m} min` : `${m} min`;
};

export const audiobookUrl = (id: number) => `/audiobook/${id}`;
