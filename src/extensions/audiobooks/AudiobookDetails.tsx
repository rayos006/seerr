import Button from '@app/components/Common/Button';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import PlayButton from '@app/components/Common/PlayButton';
import StatusBadge from '@app/components/StatusBadge';
import AudiobookCover from '@app/extensions/audiobooks/AudiobookCover';
import AudiobookRequestModal from '@app/extensions/audiobooks/AudiobookRequestModal';
import type { AudiobookDetail } from '@app/extensions/audiobooks/types';
import { formatDuration } from '@app/extensions/audiobooks/types';
import useCoverSrc from '@app/extensions/audiobooks/useCoverSrc';
import { Permission, useUser } from '@app/hooks/useUser';
import ErrorPage from '@app/pages/_error';
import {
  ArrowDownTrayIcon,
  ArrowTopRightOnSquareIcon,
  PlayIcon,
} from '@heroicons/react/24/outline';
import { MediaStatus } from '@server/constants/media';
import Image from 'next/image';
import { useEffect, useState } from 'react';
import useSWR from 'swr';

const Fact = ({ label, value }: { label: string; value?: React.ReactNode }) =>
  value ? (
    <div className="media-fact">
      <span>{label}</span>
      <span className="media-fact-value">{value}</span>
    </div>
  ) : null;

/** /audiobook/[id], in the same layout as the movie/series pages. */
const AudiobookDetails = ({ audiobook }: { audiobook?: AudiobookDetail }) => {
  const { hasPermission } = useUser();
  const { data, error, mutate } = useSWR<AudiobookDetail>(
    audiobook ? `/api/v1/audiobook/${audiobook.id}` : null,
    { fallbackData: audiobook, revalidateOnFocus: false }
  );
  const [showRequestModal, setShowRequestModal] = useState(false);
  // Phones: the Plex app no longer plays music, so open Plexamp instead.
  const [isPhone, setIsPhone] = useState(false);
  useEffect(
    () =>
      setIsPhone(
        /iPad|iPhone|iPod|Android/.test(navigator.userAgent) ||
          (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1)
      ),
    []
  );
  const plexampUrl = isPhone ? data?.plexampUrl : undefined;
  const plexUrl = plexampUrl ?? data?.mediaInfo?.mediaUrl;
  const cover = useCoverSrc(data?.audiobook?.coverUrl ?? data?.coverUrl);

  if (!data && !error) return <LoadingSpinner />;
  if (!data) return <ErrorPage statusCode={404} />;

  const status = data.mediaInfo?.status;
  const canRequest =
    hasPermission(Permission.REQUEST) &&
    (!status ||
      status === MediaStatus.UNKNOWN ||
      status === MediaStatus.DELETED);
  const edition = data.audiobook;
  const series = data.series[0];
  const duration = formatDuration(edition?.durationSeconds);
  const attributes = [
    duration,
    edition?.narrators.length
      ? `Narrated by ${edition.narrators.join(', ')}`
      : undefined,
  ].filter(Boolean);

  return (
    <div className="media-page" style={{ height: 493 }}>
      <PageTitle title={data.title} />
      <AudiobookRequestModal
        show={showRequestModal}
        hardcoverId={data.id}
        title={data.title}
        authors={data.authors}
        coverUrl={data.audiobook?.coverUrl ?? data.coverUrl}
        onComplete={() => mutate()}
        onCancel={() => setShowRequestModal(false)}
      />
      {cover && (
        <div className="media-page-bg-image overflow-hidden">
          <Image
            unoptimized
            src={cover}
            alt=""
            fill
            className="scale-110 object-cover opacity-40 blur-2xl"
            priority
          />
          <div
            className="absolute inset-0"
            style={{
              backgroundImage:
                'linear-gradient(180deg, rgba(17, 24, 39, 0.47) 0%, rgba(17, 24, 39, 1) 100%)',
            }}
          />
        </div>
      )}
      <div className="media-header">
        <div className="media-poster">
          <div className="relative" style={{ paddingBottom: '150%' }}>
            <AudiobookCover src={cover} alt={data.title} />
          </div>
        </div>
        <div className="media-title">
          <div className="media-status">
            <span className="mr-2 inline-flex rounded-full border border-orange-500 bg-orange-600/80 px-2 text-xs font-medium uppercase leading-5 tracking-wider text-white">
              Audiobook
            </span>
            {status && status !== MediaStatus.UNKNOWN && (
              <StatusBadge
                status={status}
                title={data.title}
                serviceUrl={data.serviceUrl}
                downloadItem={data.mediaInfo?.downloadStatus ?? []}
                inProgress={(data.mediaInfo?.downloadStatus ?? []).length > 0}
              />
            )}
          </div>
          <h1>
            {data.title}{' '}
            {data.releaseYear && (
              <span className="media-year">({data.releaseYear})</span>
            )}
          </h1>
          <span className="media-attributes">
            {data.authors.join(', ')}
            {attributes.map((a) => (
              <span key={a}>
                <span className="mx-1">|</span>
                {a}
              </span>
            ))}
          </span>
        </div>
        <div className="media-actions">
          {plexUrl && (
            <PlayButton
              links={[
                {
                  text: plexampUrl ? 'Play on Plexamp' : 'Play on Plex',
                  url: plexUrl,
                  svg: <PlayIcon />,
                },
              ]}
            />
          )}
          {data.serviceUrl && hasPermission(Permission.MANAGE_REQUESTS) && (
            <a href={data.serviceUrl} target="_blank" rel="noreferrer">
              <Button buttonType="ghost">
                <ArrowTopRightOnSquareIcon />
                <span>Open in Chaptarr</span>
              </Button>
            </a>
          )}
          {canRequest && (
            <Button
              buttonType="primary"
              onClick={() => setShowRequestModal(true)}
            >
              <ArrowDownTrayIcon />
              <span>Request</span>
            </Button>
          )}
        </div>
      </div>
      <div className="media-overview">
        <div className="media-overview-left">
          {data.subtitle && <div className="tagline">{data.subtitle}</div>}
          <h2>Overview</h2>
          <p className="whitespace-pre-line">
            {data.description ?? 'Overview unavailable.'}
          </p>
          {data.partial && (
            <p className="mt-4 text-sm text-gray-400">
              Showing saved details; Hardcover is unavailable right now.
            </p>
          )}
        </div>
        <div className="media-overview-right">
          <div className="media-facts">
            <Fact label="Author" value={data.authors.join(', ')} />
            <Fact label="Narrator" value={edition?.narrators.join(', ')} />
            <Fact label="Length" value={duration} />
            <Fact
              label="Series"
              value={
                series
                  ? `${series.name}${series.position ? ` #${series.position}` : ''}`
                  : undefined
              }
            />
            <Fact label="Publisher" value={edition?.publisher} />
            <Fact label="Released" value={edition?.releaseDate} />
            <Fact label="Genres" value={data.genres.slice(0, 4).join(', ')} />
            <Fact
              label="Rating"
              value={data.rating ? `${data.rating.toFixed(1)} / 5` : undefined}
            />
            <Fact
              label="Links"
              value={
                <span className="flex gap-3">
                  {data.slug && (
                    <a
                      href={`https://hardcover.app/books/${data.slug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:underline"
                    >
                      Hardcover
                    </a>
                  )}
                  {edition?.asin && (
                    <a
                      href={`https://www.audible.com/pd/${edition.asin}`}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:underline"
                    >
                      Audible
                    </a>
                  )}
                </span>
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default AudiobookDetails;
