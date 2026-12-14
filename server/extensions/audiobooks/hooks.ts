/**
 * The only extension module imported by core entities/subscribers/agents.
 * It has no static imports beyond constants: the implementations load on
 * first call, so core <-> extension import cycles cannot break module
 * initialisation.
 */
import { MediaType } from '@server/constants/media';
import type Media from '@server/entity/Media';
import type { MediaRequest } from '@server/entity/MediaRequest';
import type { User } from '@server/entity/User';
import type { MediaRequestBody } from '@server/interfaces/api/requestInterfaces';
import type { Notification } from '@server/lib/notifications';

export const isAudiobook = (type: unknown): boolean =>
  type === MediaType.AUDIOBOOK;

/** Movies and audiobooks are single items: no seasons. */
export const isSingleItem = (type: unknown): boolean =>
  type === MediaType.MOVIE || type === MediaType.AUDIOBOOK;

/** Media type label for notification agents. */
export const audiobookLabel = 'Audiobook';

export const createAudiobookRequest = async (
  body: MediaRequestBody,
  user: User,
  options: { isAutoRequest?: boolean } = {}
): Promise<MediaRequest> =>
  (await import('./lib/request')).createAudiobookRequest(body, user, options);

export const sendAudiobookNotification = async (
  request: MediaRequest,
  media: Media,
  type: Notification
): Promise<void> =>
  (await import('./lib/notifications')).sendAudiobookNotification(
    request,
    media,
    type
  );

export const notifyAudiobookAvailable = async (
  request: MediaRequest
): Promise<void> =>
  (await import('./lib/notifications')).notifyAudiobookAvailable(request);

export const sendToChaptarr = async (request: MediaRequest): Promise<boolean> =>
  (await import('./lib/sendToChaptarr')).sendToChaptarr(request);
