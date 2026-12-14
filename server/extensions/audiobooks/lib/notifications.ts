import { MediaStatus } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import type { MediaRequest } from '@server/entity/MediaRequest';
import { getHardcoverClient } from '@server/extensions/audiobooks/hardcover/client';
import { getMetadata } from '@server/extensions/audiobooks/lib/metadata';
import notificationManager, { Notification } from '@server/lib/notifications';
import logger from '@server/logger';
import { truncate } from 'lodash';
import type { EntityManager } from 'typeorm';

const EVENTS: Partial<
  Record<Notification, { event: string; admin: boolean; system: boolean }>
> = {
  [Notification.MEDIA_AVAILABLE]: {
    event: 'Audiobook Now Available',
    admin: false,
    system: true,
  },
  [Notification.MEDIA_APPROVED]: {
    event: 'Audiobook Request Approved',
    admin: false,
    system: true,
  },
  [Notification.MEDIA_DECLINED]: {
    event: 'Audiobook Request Declined',
    admin: false,
    system: true,
  },
  [Notification.MEDIA_PENDING]: {
    event: 'New Audiobook Request',
    admin: true,
    system: true,
  },
  [Notification.MEDIA_AUTO_REQUESTED]: {
    event: 'Audiobook Request Automatically Submitted',
    admin: false,
    system: false,
  },
  [Notification.MEDIA_AUTO_APPROVED]: {
    event: 'Audiobook Request Automatically Approved',
    admin: true,
    system: true,
  },
  [Notification.MEDIA_FAILED]: {
    event: 'Audiobook Request Failed',
    admin: true,
    system: true,
  },
};

/** Audiobook counterpart of MediaRequest.sendNotification. */
export const sendAudiobookNotification = async (
  request: MediaRequest,
  media: Media,
  type: Notification
): Promise<void> => {
  const kind = EVENTS[type];
  if (!kind) return;

  try {
    const meta = await getMetadata(media.tmdbId);
    // Synopsis is optional; it comes from the (cached) Hardcover detail.
    const detail = await getHardcoverClient()
      .getBook(media.tmdbId)
      .catch(() => undefined);

    const title = meta?.title ?? detail?.title ?? `Audiobook ${media.tmdbId}`;
    const authors = meta?.authors?.length ? meta.authors : detail?.authors;
    const narrators = meta?.narrators ?? [];

    notificationManager.sendNotification(type, {
      media,
      request,
      notifyAdmin: kind.admin,
      notifySystem: kind.system,
      notifyUser: kind.admin ? undefined : request.requestedBy,
      event: kind.event,
      subject: `${title}${authors?.length ? ` by ${authors.join(', ')}` : ''}`,
      message: detail?.description
        ? truncate(detail.description, {
            length: 500,
            separator: /\s/,
            omission: '…',
          })
        : undefined,
      image: meta?.coverUrl ?? detail?.coverUrl ?? undefined,
      extra: narrators.length
        ? [{ name: 'Narrated by', value: narrators.join(', ') }]
        : undefined,
    });
  } catch (e) {
    logger.error('Something went wrong sending audiobook notification', {
      label: 'Audiobooks',
      errorMessage: (e as Error).message,
      requestId: request.id,
      mediaId: media.id,
    });
  }
};

/** Notify the requester once the audiobook's media is AVAILABLE. */
export const notifyAudiobookAvailable = async (
  request: MediaRequest,
  manager?: EntityManager
): Promise<void> => {
  const media = await (manager ?? getRepository(Media).manager).findOne(Media, {
    where: { id: request.media.id },
  });
  if (media?.status !== MediaStatus.AVAILABLE) return;
  await sendAudiobookNotification(request, media, Notification.MEDIA_AVAILABLE);
};
