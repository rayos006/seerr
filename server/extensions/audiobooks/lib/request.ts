import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import {
  BlocklistedMediaError,
  DuplicateMediaRequestError,
  MediaRequest,
  RequestPermissionError,
} from '@server/entity/MediaRequest';
import { User } from '@server/entity/User';
import { getHardcoverClient } from '@server/extensions/audiobooks/hardcover/client';
import {
  snapshotFromHardcover,
  upsertMetadata,
} from '@server/extensions/audiobooks/lib/metadata';
import type { MediaRequestBody } from '@server/interfaces/api/requestInterfaces';
import { Permission } from '@server/lib/permissions';
import logger from '@server/logger';
import { In } from 'typeorm';

const ACTIVE = [MediaRequestStatus.PENDING, MediaRequestStatus.APPROVED];

/**
 * Audiobook counterpart of MediaRequest.createRequest. Runs inside the same
 * user/media locks. `mediaId` is the Hardcover book id.
 *
 * Every user with the core REQUEST permission may request audiobooks;
 * AUTO_APPROVE or MANAGE_REQUESTS approves immediately. No quota yet.
 */
export const createAudiobookRequest = async (
  body: MediaRequestBody,
  user: User,
  options: { isAutoRequest?: boolean } = {}
): Promise<MediaRequest> => {
  const mediaRepository = getRepository(Media);
  const requestRepository = getRepository(MediaRequest);

  let requestUser = user;
  if (
    body.userId &&
    !user.hasPermission([Permission.MANAGE_USERS, Permission.MANAGE_REQUESTS])
  ) {
    throw new RequestPermissionError(
      'You do not have permission to modify the request user.'
    );
  } else if (body.userId) {
    requestUser = await getRepository(User).findOneOrFail({
      where: { id: body.userId },
    });
  }

  if (!requestUser.hasPermission(Permission.REQUEST)) {
    throw new RequestPermissionError(
      'You do not have permission to request audiobooks.'
    );
  }

  const hardcoverId = Number(body.mediaId);
  const book = await getHardcoverClient().getBook(hardcoverId);
  if (!book?.audiobook) {
    throw new RequestPermissionError(
      'This book has no audiobook edition on Hardcover.'
    );
  }

  let media = await mediaRepository.findOne({
    where: { tmdbId: hardcoverId, mediaType: MediaType.AUDIOBOOK },
  });

  if (media?.status === MediaStatus.BLOCKLISTED) {
    throw new BlocklistedMediaError('This media is blocklisted.');
  }
  if (media?.status === MediaStatus.AVAILABLE) {
    throw new DuplicateMediaRequestError(
      'This audiobook is already available.'
    );
  }
  const active = media
    ? await requestRepository.count({
        where: { media: { id: media.id }, status: In(ACTIVE) },
      })
    : 0;
  if (active > 0) {
    throw new DuplicateMediaRequestError(
      'Request for this audiobook already exists.'
    );
  }

  if (!media) {
    media = new Media({
      tmdbId: hardcoverId,
      mediaType: MediaType.AUDIOBOOK,
      status: MediaStatus.PENDING,
      status4k: MediaStatus.UNKNOWN,
    });
    // The column defaults to now; it should mean "landed in the library".
    media.mediaAddedAt = null as unknown as Date;
  } else {
    media.status = MediaStatus.PENDING;
  }
  media = await mediaRepository.save(media);
  await upsertMetadata(media, snapshotFromHardcover(book));

  const autoApprove = user.hasPermission(
    [Permission.AUTO_APPROVE, Permission.MANAGE_REQUESTS],
    { type: 'or' }
  );

  const request = new MediaRequest({
    type: MediaType.AUDIOBOOK,
    media,
    requestedBy: requestUser,
    status: autoApprove
      ? MediaRequestStatus.APPROVED
      : MediaRequestStatus.PENDING,
    modifiedBy: autoApprove ? user : undefined,
    is4k: false,
    isAutoRequest: options.isAutoRequest ?? false,
    seasons: [],
  });
  await requestRepository.save(request);

  logger.info('Audiobook requested', {
    label: 'Audiobooks',
    requestId: request.id,
    hardcoverId,
    title: book.title,
    autoApproved: autoApprove,
  });
  return request;
};
