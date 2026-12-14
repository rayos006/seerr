import TitleCard from '@app/components/TitleCard';
import AudiobookCard from '@app/extensions/audiobooks/AudiobookCard';
import type { AudiobookSummary } from '@app/extensions/audiobooks/types';
import { useInView } from 'react-intersection-observer';
import useSWR from 'swr';

/** Audiobook card from a media row (Recently Added); local data only. */
const AudiobookMediaCard = ({ hardcoverId }: { hardcoverId: number }) => {
  const { ref, inView } = useInView({ triggerOnce: true });
  const { data } = useSWR<AudiobookSummary>(
    inView ? `/api/v1/audiobook/${hardcoverId}/summary` : null,
    { revalidateOnFocus: false }
  );
  return (
    <div ref={ref}>
      {data ? (
        <AudiobookCard
          id={hardcoverId}
          title={data.title}
          authors={data.authors}
          coverUrl={data.coverUrl}
          year={data.releaseYear}
          status={data.mediaInfo?.status}
        />
      ) : (
        <TitleCard.Placeholder />
      )}
    </div>
  );
};

export default AudiobookMediaCard;
