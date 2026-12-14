/** Chaptarr (Readarr fork) API v1 shapes used by the audiobook extension. */

export interface ChaptarrSettings {
  id: number;
  name: string;
  hostname: string;
  port: number;
  apiKey: string;
  useSsl: boolean;
  baseUrl?: string;
  qualityProfileId: number;
  metadataProfileId: number;
  rootFolderPath: string;
  /** Search indexers as soon as a request is approved. */
  searchOnAdd: boolean;
  isDefault: boolean;
  externalUrl?: string;
  syncEnabled: boolean;
}

export interface ChaptarrStatistics {
  bookFileCount?: number;
  bookCount?: number;
  sizeOnDisk?: number;
}

export interface ChaptarrAuthor {
  id?: number;
  authorName: string;
  foreignAuthorId: string;
  path?: string;
  monitored?: boolean;
  audiobookMonitored?: boolean;
  audiobookMonitorNewItems?: string;
  audiobookMonitorFuture?: boolean;
  audiobookQualityProfileId?: number;
  audiobookMetadataProfileId?: number;
  audiobookRootFolderPath?: string;
  rootFolderPath?: string;
  statistics?: ChaptarrStatistics;
  addOptions?: { monitor: string; searchForMissingBooks: boolean };
  [key: string]: unknown;
}

export interface ChaptarrBook {
  id?: number;
  title: string;
  authorId?: number;
  author?: ChaptarrAuthor;
  foreignBookId: string;
  titleSlug?: string;
  /** e.g. "hc:427578" when the book is linked to Hardcover. */
  hardcoverBookId?: string | null;
  monitored?: boolean;
  audiobookMonitored?: boolean;
  mediaType?: string;
  statistics?: ChaptarrStatistics;
  addOptions?: { searchForNewBook: boolean };
  [key: string]: unknown;
}

export interface ChaptarrProfile {
  id: number;
  name: string;
}

export interface ChaptarrRootFolder {
  id: number;
  path: string;
  freeSpace?: number;
  accessible?: boolean;
}

export interface ChaptarrQueueItem {
  id: number;
  bookId?: number;
  authorId?: number;
  title?: string;
  size?: number;
  sizeleft?: number;
  timeleft?: string;
  estimatedCompletionTime?: string;
  status?: string;
  trackedDownloadState?: string;
  downloadId?: string;
}

export interface ChaptarrSystemStatus {
  version: string;
  appName?: string;
  instanceName?: string;
}

export interface ChaptarrRequestOutcome {
  /**
   * available: book already has files, nothing to download.
   * monitored: existing catalogue entry was monitored (and searched).
   * added: book (and author if new) was added.
   */
  kind: 'available' | 'monitored' | 'added';
  bookId: number;
  authorId: number;
  titleSlug?: string;
}
