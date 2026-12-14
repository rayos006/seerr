import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { MediaRequest } from '@server/entity/MediaRequest';
import { upsertMetadata } from '@server/extensions/audiobooks/lib/metadata';
import { sendAudiobookNotification } from '@server/extensions/audiobooks/lib/notifications';
import {
  chaptarrFor,
  getDefaultChaptarr,
} from '@server/extensions/audiobooks/lib/settings';
import { Notification } from '@server/lib/notifications';
import logger from '@server/logger';

const pending = new Set<Promise<void>>();

/** Resolves once every in-flight Chaptarr hand-off has finished (tests). */
export const settleChaptarrSends = async (): Promise<void> => {
  while (pending.size) await Promise.allSettled([...pending]);
};

const markFailed = async (request: MediaRequest, reason: string) => {
  logger.warn(`Audiobook request failed: ${reason}`, {
    label: 'Audiobooks',
    requestId: request.id,
    mediaId: request.media.id,
  });
  try {
    const repo = getRepository(MediaRequest);
    const fresh = await repo.findOne({ where: { id: request.id } });
    if (fresh && fresh.status !== MediaRequestStatus.FAILED) {
      fresh.status = MediaRequestStatus.FAILED;
      await repo.save(fresh);
    }
    const media = await getRepository(Media).findOne({
      where: { id: request.media.id },
    });
    if (media) {
      await sendAudiobookNotification(
        request,
        media,
        Notification.MEDIA_FAILED
      );
    }
  } catch (e) {
    logger.error('Failed to mark audiobook request as FAILED', {
      label: 'Audiobooks',
      requestId: request.id,
      errorMessage: (e as Error).message,
    });
  }
};

/**
 * Send an APPROVED audiobook request to Chaptarr. Like core's sendToRadarr,
 * the Chaptarr calls run after the current transaction (not awaited), so a
 * slow Chaptarr never holds a database transaction open.
 *
 * Returns false: notifications are left to the normal flow.
 */
export const sendToChaptarr = async (
  request: MediaRequest
): Promise<boolean> => {
  if (
    request.status !== MediaRequestStatus.APPROVED ||
    request.type !== MediaType.AUDIOBOOK
  ) {
    return false;
  }

  const server = getDefaultChaptarr();
  if (!server) {
    logger.warn('No Chaptarr server configured; request stays approved', {
      label: 'Audiobooks',
      requestId: request.id,
    });
    return false;
  }

  const hardcoverId = request.media.tmdbId;
  const work = new Promise<void>((resolve) => setImmediate(resolve)).then(
    async () => {
      try {
        const outcome = await chaptarrFor(server).requestAudiobook(
          hardcoverId,
          {
            qualityProfileId: server.qualityProfileId,
            metadataProfileId: server.metadataProfileId,
            rootFolderPath: server.rootFolderPath,
            search: server.searchOnAdd,
          }
        );

        const mediaRepository = getRepository(Media);
        const media = await mediaRepository.findOne({
          where: { id: request.media.id },
        });
        if (!media) throw new Error('Media data not found');

        media.serviceId = server.id;
        media.externalServiceId = outcome.bookId;
        media.externalServiceSlug = outcome.titleSlug ?? null;
        if (outcome.kind === 'available') {
          // Completes the request and sends "available" via core subscribers.
          media.status = MediaStatus.AVAILABLE;
        }
        await mediaRepository.save(media);
        await upsertMetadata(media, {
          chaptarrBookId: outcome.bookId,
          chaptarrAuthorId: outcome.authorId,
        });

        logger.info(`Sent audiobook request to Chaptarr (${outcome.kind})`, {
          label: 'Audiobooks',
          requestId: request.id,
          hardcoverId,
          chaptarrBookId: outcome.bookId,
        });
      } catch (e) {
        await markFailed(request, (e as Error).message);
      }
    }
  );
  pending.add(work);
  work.finally(() => pending.delete(work));

  return false;
};
