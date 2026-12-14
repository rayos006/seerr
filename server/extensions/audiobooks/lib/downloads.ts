import { MediaType } from '@server/constants/media';
import type { ChaptarrQueueItem } from '@server/extensions/audiobooks/chaptarr/types';
import type { DownloadingItem } from '@server/lib/downloadtracker';

/**
 * Chaptarr's download queue, like core's downloadTracker does for Radarr and
 * Sonarr. Filled every minute; Media.downloadStatus reads it on load, which
 * turns the "Requested" badge into "Processing" with a progress bar.
 *
 * Imports only constants and types: Media.ts loads this module.
 */
const byServer: Record<number, DownloadingItem[]> = {};

export const audiobookDownloads = (
  serverId?: number | null,
  bookId?: number | null
): DownloadingItem[] =>
  serverId == null || bookId == null
    ? []
    : (byServer[serverId] ?? []).filter((i) => i.externalId === bookId);

export const setAudiobookDownloads = (
  serverId: number,
  queue: ChaptarrQueueItem[]
): void => {
  byServer[serverId] = queue
    .filter((q) => q.bookId)
    .map((q) => ({
      mediaType: MediaType.AUDIOBOOK,
      externalId: q.bookId!,
      size: q.size ?? 0,
      sizeLeft: q.sizeleft ?? 0,
      status: q.status ?? 'queued',
      timeLeft: q.timeleft ?? '',
      estimatedCompletionTime: q.estimatedCompletionTime
        ? new Date(q.estimatedCompletionTime)
        : new Date(),
      title: q.title ?? '',
      downloadId: q.downloadId ?? '',
    }));
};
