import Slider from '@app/components/Slider';
import AudiobookCard from '@app/extensions/audiobooks/AudiobookCard';
import type { AudiobookResultsPage } from '@app/extensions/audiobooks/types';
import { ArrowRightCircleIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import useSWR from 'swr';

interface AudiobookSliderProps {
  sliderKey: string;
  title: string;
  /** API url returning an AudiobookResultsPage. */
  url: string | null;
  linkUrl?: string;
  /** Hide the whole row when there are no results (search). */
  hideEmpty?: boolean;
}

const AudiobookSlider = ({
  sliderKey,
  title,
  url,
  linkUrl,
  hideEmpty = false,
}: AudiobookSliderProps) => {
  const { data, error } = useSWR<AudiobookResultsPage>(url, {
    // Hardcover answers are cached server-side for hours; no need to refetch.
    revalidateOnFocus: false,
    dedupingInterval: 10 * 60 * 1000,
  });

  if (!url || (hideEmpty && (error || (data && data.results.length === 0)))) {
    return null;
  }

  return (
    <>
      <div className="slider-header">
        {linkUrl ? (
          <Link href={linkUrl} className="slider-title min-w-0 pr-16">
            <span className="truncate">{title}</span>
            <ArrowRightCircleIcon />
          </Link>
        ) : (
          <div className="slider-title">
            <span>{title}</span>
          </div>
        )}
      </div>
      <Slider
        sliderKey={sliderKey}
        isLoading={!data && !error}
        isEmpty={!!error || data?.results.length === 0}
        emptyMessage={
          error ? 'Audiobooks are unavailable right now.' : 'No audiobooks.'
        }
        items={data?.results.map((book) => (
          <AudiobookCard
            key={`${sliderKey}-${book.id}`}
            id={book.id}
            title={book.title}
            authors={book.authors}
            coverUrl={book.coverUrl}
            year={book.releaseYear}
            status={book.mediaInfo?.status}
            inProgress={(book.mediaInfo?.downloadStatus ?? []).length > 0}
          />
        ))}
      />
    </>
  );
};

export default AudiobookSlider;
