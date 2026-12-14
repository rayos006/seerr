import Badge from '@app/components/Common/Badge';
import Button from '@app/components/Common/Button';
import CachedImage from '@app/components/Common/CachedImage';
import StatusBadge from '@app/components/StatusBadge';
import AudiobookCover from '@app/extensions/audiobooks/AudiobookCover';
import type { AudiobookSummary } from '@app/extensions/audiobooks/types';
import { audiobookUrl } from '@app/extensions/audiobooks/types';
import useCoverSrc from '@app/extensions/audiobooks/useCoverSrc';
import useToasts from '@app/hooks/useToasts';
import { Permission, useUser } from '@app/hooks/useUser';
import {
  ArrowPathIcon,
  CheckIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/24/solid';
import { MediaRequestStatus } from '@server/constants/media';
import type { MediaRequest } from '@server/entity/MediaRequest';
import type { NonFunctionProperties } from '@server/interfaces/api/common';
import axios from 'axios';
import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import useSWR, { mutate } from 'swr';

interface AudiobookRequestProps {
  request: NonFunctionProperties<MediaRequest>;
  /** card: Recent Requests slider. row: /requests list. */
  variant: 'card' | 'row';
  revalidateList?: () => void;
}

/**
 * Audiobook request in the request lists. Display data comes from the local
 * snapshot (/summary), so lists never call Hardcover.
 */
const AudiobookRequest = ({
  request,
  variant,
  revalidateList,
}: AudiobookRequestProps) => {
  const { user, hasPermission } = useUser();
  const { addToast } = useToasts();
  const [busy, setBusy] = useState<string | null>(null);
  const hardcoverId = request.media.tmdbId;

  const { data: book } = useSWR<AudiobookSummary>(
    `/api/v1/audiobook/${hardcoverId}/summary`,
    { revalidateOnFocus: false }
  );
  const { data: requestData, mutate: revalidate } = useSWR<
    NonFunctionProperties<MediaRequest>
  >(`/api/v1/request/${request.id}`, { fallbackData: request });
  const r = requestData ?? request;

  const act = async (
    key: string,
    call: () => Promise<unknown>,
    error: string
  ) => {
    setBusy(key);
    try {
      await call();
      revalidate();
      revalidateList?.();
      mutate('/api/v1/request/count');
    } catch {
      addToast(error, { appearance: 'error', autoDismiss: true });
    } finally {
      setBusy(null);
    }
  };

  const isAdmin = hasPermission(Permission.MANAGE_REQUESTS);
  const isOwnPending =
    r.status === MediaRequestStatus.PENDING && r.requestedBy.id === user?.id;
  const title = book?.title ?? 'Audiobook';
  const subtitle = [
    book?.authors.join(', '),
    book?.narrators.length ? `narrated by ${book.narrators[0]}` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');

  const backdrop = useCoverSrc(book?.coverUrl);

  const status =
    r.status === MediaRequestStatus.DECLINED ? (
      <Badge badgeType="danger">Declined</Badge>
    ) : r.status === MediaRequestStatus.FAILED ? (
      <Badge badgeType="danger">Failed</Badge>
    ) : (
      <StatusBadge
        status={r.media.status}
        title={title}
        downloadItem={r.media.downloadStatus ?? []}
        inProgress={(r.media.downloadStatus ?? []).length > 0}
      />
    );

  const actions = (
    <div className="flex flex-wrap items-end gap-2">
      {isAdmin && r.status === MediaRequestStatus.PENDING && (
        <>
          <Button
            buttonType="success"
            buttonSize="sm"
            disabled={!!busy}
            onClick={() =>
              act(
                'approve',
                () => axios.post(`/api/v1/request/${r.id}/approve`),
                'Could not approve the request.'
              )
            }
          >
            <CheckIcon />
            <span>Approve</span>
          </Button>
          <Button
            buttonType="danger"
            buttonSize="sm"
            disabled={!!busy}
            onClick={() =>
              act(
                'decline',
                () => axios.post(`/api/v1/request/${r.id}/decline`),
                'Could not decline the request.'
              )
            }
          >
            <XMarkIcon />
            <span>Decline</span>
          </Button>
        </>
      )}
      {isAdmin && r.status === MediaRequestStatus.FAILED && (
        <Button
          buttonType="primary"
          buttonSize="sm"
          disabled={!!busy}
          onClick={() =>
            act(
              'retry',
              () => axios.post(`/api/v1/request/${r.id}/retry`),
              'Could not retry the request.'
            )
          }
        >
          <ArrowPathIcon className={busy === 'retry' ? 'animate-spin' : ''} />
          <span>Retry</span>
        </Button>
      )}
      {(isOwnPending || (isAdmin && variant === 'row')) && (
        <Button
          buttonType="danger"
          buttonSize="sm"
          disabled={!!busy}
          onClick={() =>
            act(
              'delete',
              () => axios.delete(`/api/v1/request/${r.id}`),
              'Could not remove the request.'
            )
          }
        >
          <TrashIcon />
          <span>{isOwnPending ? 'Cancel Request' : 'Delete'}</span>
        </Button>
      )}
    </div>
  );

  const requester = (
    <Link
      href={`/users/${r.requestedBy.id}`}
      className="group flex items-center truncate"
    >
      <span className="avatar-sm">
        <CachedImage
          type="avatar"
          src={r.requestedBy.avatar}
          alt=""
          className="avatar-sm object-cover"
          width={20}
          height={20}
        />
      </span>
      <span className="truncate text-sm font-semibold group-hover:text-white group-hover:underline">
        {r.requestedBy.displayName}
      </span>
    </Link>
  );

  const cover = (
    <Link
      href={audiobookUrl(hardcoverId)}
      className="relative w-12 flex-shrink-0 overflow-hidden rounded-md sm:w-16"
      style={{ aspectRatio: '2 / 3' }}
    >
      <AudiobookCover src={book?.coverUrl} alt={title} />
    </Link>
  );

  const heading = (
    <>
      <div className="text-xs font-medium text-white">
        <span className="mr-2 rounded-full border border-orange-500 bg-orange-600/80 px-2 uppercase tracking-wider">
          Audiobook
        </span>
        {book?.releaseYear}
      </div>
      <Link
        href={audiobookUrl(hardcoverId)}
        className="min-w-0 truncate text-base font-bold text-white hover:underline sm:text-lg"
      >
        {title}
      </Link>
      {subtitle && <div className="truncate text-sm">{subtitle}</div>}
    </>
  );

  if (variant === 'card') {
    // Same layout as core RequestCard: artwork backdrop fading to dark,
    // year + title, requester, status, poster on the right.
    return (
      <div className="relative flex w-72 overflow-hidden rounded-xl bg-gray-800 bg-cover bg-center p-4 text-gray-400 shadow ring-1 ring-gray-700 sm:w-96">
        {backdrop && (
          <div className="absolute inset-0 z-0 overflow-hidden">
            <Image
              unoptimized
              src={backdrop}
              alt=""
              fill
              className="scale-110 object-cover blur-sm"
            />
            <div
              className="absolute inset-0"
              style={{
                backgroundImage:
                  'linear-gradient(135deg, rgba(17, 24, 39, 0.47) 0%, rgba(17, 24, 39, 1) 75%)',
              }}
            />
          </div>
        )}
        <div className="relative z-10 flex min-w-0 flex-1 flex-col pr-4">
          <div className="hidden text-xs font-medium text-white sm:flex">
            {book?.releaseYear}
          </div>
          <Link
            href={audiobookUrl(hardcoverId)}
            className="overflow-hidden overflow-ellipsis whitespace-nowrap text-base font-bold text-white hover:underline sm:text-lg"
          >
            {title}
          </Link>
          {(isAdmin || hasPermission(Permission.REQUEST_VIEW)) && (
            <div className="card-field">{requester}</div>
          )}
          <div className="mt-2 flex items-center text-sm sm:mt-1">
            <span className="mr-2 hidden font-bold sm:block">Status</span>
            {status}
          </div>
          <div className="mt-2 flex flex-1 items-end">{actions}</div>
        </div>
        <Link
          href={audiobookUrl(hardcoverId)}
          className="relative z-10 w-20 flex-shrink-0 scale-100 transform-gpu cursor-pointer overflow-hidden rounded-md shadow-sm transition duration-300 hover:scale-105 hover:shadow-md sm:w-28"
          style={{ aspectRatio: '2 / 3' }}
        >
          <AudiobookCover src={book?.coverUrl} alt={title} />
        </Link>
      </div>
    );
  }

  return (
    <div className="relative flex w-full flex-col justify-between overflow-hidden rounded-xl bg-gray-800 py-2 text-gray-400 shadow-md ring-1 ring-gray-700 xl:h-28 xl:flex-row">
      <div className="relative flex w-full flex-col justify-between overflow-hidden sm:flex-row">
        <div className="relative z-10 flex w-full items-center overflow-hidden pl-4 pr-4 sm:pr-0 xl:w-7/12 2xl:w-2/3">
          {cover}
          <div className="flex min-w-0 flex-col justify-center overflow-hidden pl-2 xl:pl-4">
            {heading}
          </div>
        </div>
        <div className="z-10 ml-4 mt-4 flex w-full flex-col justify-center gap-1 overflow-hidden pr-4 text-sm sm:ml-2 sm:mt-0 xl:flex-1 xl:pr-0">
          <div className="card-field">
            <span className="card-field-name">Status</span>
            {status}
          </div>
          <div className="card-field">
            <span className="card-field-name">Requested</span>
            <span className="flex truncate text-sm text-gray-300">
              {new Date(r.createdAt).toLocaleDateString()}
              <span className="mx-1">by</span>
              {requester}
            </span>
          </div>
        </div>
      </div>
      <div className="z-10 mt-4 flex w-full flex-col justify-center pl-4 pr-4 xl:mt-0 xl:w-96 xl:items-end xl:pl-0">
        {actions}
      </div>
    </div>
  );
};

export default AudiobookRequest;
