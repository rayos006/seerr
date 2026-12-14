import Button from '@app/components/Common/Button';
import StatusBadgeMini from '@app/components/Common/StatusBadgeMini';
import AudiobookCover from '@app/extensions/audiobooks/AudiobookCover';
import AudiobookRequestModal from '@app/extensions/audiobooks/AudiobookRequestModal';
import { audiobookUrl } from '@app/extensions/audiobooks/types';
import { useIsTouch } from '@app/hooks/useIsTouch';
import { Permission, useUser } from '@app/hooks/useUser';
import { ArrowDownTrayIcon } from '@heroicons/react/24/outline';
import { MediaStatus } from '@server/constants/media';
import Link from 'next/link';
import { useEffect, useState } from 'react';

interface AudiobookCardProps {
  id: number;
  title: string;
  authors: string[];
  coverUrl?: string | null;
  year?: number | null;
  status?: MediaStatus;
  inProgress?: boolean;
  canExpand?: boolean;
}

/** TitleCard look-alike for audiobooks (same size, badge and hover). */
const AudiobookCard = ({
  id,
  title,
  authors,
  coverUrl,
  year,
  status,
  inProgress = false,
  canExpand = false,
}: AudiobookCardProps) => {
  const isTouch = useIsTouch();
  const { hasPermission } = useUser();
  const [showDetail, setShowDetail] = useState(false);
  const [currentStatus, setCurrentStatus] = useState(status);
  const [showRequestModal, setShowRequestModal] = useState(false);

  useEffect(() => setCurrentStatus(status), [status]);

  const canRequest =
    hasPermission(Permission.REQUEST) &&
    (!currentStatus ||
      currentStatus === MediaStatus.UNKNOWN ||
      currentStatus === MediaStatus.DELETED);

  return (
    <div className={canExpand ? 'w-full' : 'w-36 sm:w-36 md:w-44'}>
      <AudiobookRequestModal
        show={showRequestModal}
        hardcoverId={id}
        title={title}
        authors={authors}
        coverUrl={coverUrl}
        onComplete={setCurrentStatus}
        onCancel={() => setShowRequestModal(false)}
      />
      <div
        className={`relative transform-gpu cursor-default overflow-hidden rounded-xl bg-gray-800 outline-none ring-1 transition duration-300 ${
          showDetail
            ? 'scale-105 shadow-lg ring-gray-500'
            : 'scale-100 shadow ring-gray-700'
        }`}
        style={{ paddingBottom: '150%' }}
        onMouseEnter={() => !isTouch && setShowDetail(true)}
        onMouseLeave={() => setShowDetail(false)}
        onClick={() => setShowDetail(true)}
        onKeyDown={(e) => e.key === 'Enter' && setShowDetail(true)}
        role="link"
        tabIndex={0}
      >
        <AudiobookCover src={coverUrl} alt={title} />

        <div className="absolute left-0 right-0 flex items-center justify-between p-2">
          <div className="pointer-events-none z-40 self-start rounded-full border border-orange-500 bg-orange-600/80 shadow-md">
            <div className="flex h-4 items-center px-2 py-2 text-center text-xs font-medium uppercase tracking-wider text-white sm:h-5">
              Audiobook
            </div>
          </div>
          {currentStatus && currentStatus !== MediaStatus.UNKNOWN && (
            <div className="pointer-events-none z-40 flex items-center">
              <StatusBadgeMini
                status={currentStatus}
                inProgress={inProgress}
                shrink
              />
            </div>
          )}
        </div>

        <div
          className={`absolute inset-0 overflow-hidden rounded-xl transition-opacity duration-300 ${
            showDetail ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        >
          <Link
            href={audiobookUrl(id)}
            className="absolute inset-0 h-full w-full cursor-pointer overflow-hidden text-left"
            style={{
              background:
                'linear-gradient(180deg, rgba(45, 55, 72, 0.4) 0%, rgba(45, 55, 72, 0.9) 100%)',
            }}
          >
            <div className="flex h-full w-full items-end">
              <div
                className={`px-2 text-white ${canRequest ? 'pb-11' : 'pb-2'}`}
              >
                {year && <div className="text-sm font-medium">{year}</div>}
                <h1
                  className="whitespace-normal text-xl font-bold leading-tight"
                  style={{
                    WebkitLineClamp: 3,
                    display: '-webkit-box',
                    overflow: 'hidden',
                    WebkitBoxOrient: 'vertical',
                    wordBreak: 'break-word',
                  }}
                >
                  {title}
                </h1>
                {authors.length > 0 && (
                  <div
                    className="whitespace-normal text-xs"
                    style={{
                      WebkitLineClamp: 2,
                      display: '-webkit-box',
                      overflow: 'hidden',
                      WebkitBoxOrient: 'vertical',
                    }}
                  >
                    {authors.join(', ')}
                  </div>
                )}
              </div>
            </div>
          </Link>
          {canRequest && (
            <div className="absolute bottom-0 left-0 right-0 flex justify-between px-2 py-2">
              <Button
                buttonType="primary"
                buttonSize="sm"
                className="h-7 w-full"
                onClick={(e) => {
                  e.preventDefault();
                  setShowRequestModal(true);
                }}
              >
                <ArrowDownTrayIcon />
                <span>Request</span>
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default AudiobookCard;
