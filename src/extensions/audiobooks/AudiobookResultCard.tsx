import AudiobookCard from '@app/extensions/audiobooks/AudiobookCard';
import type { AudiobookResult } from '@app/extensions/audiobooks/types';

/** Search results mix audiobooks in with TMDB titles. */
export const isAudiobookResult = (item: unknown): item is AudiobookResult =>
  (item as { mediaType?: string } | null)?.mediaType === 'audiobook';

/** Audiobook in a results grid (search), sized like the other cards. */
const AudiobookResultCard = ({ book }: { book: AudiobookResult }) => (
  <AudiobookCard
    id={book.id}
    title={book.title}
    authors={book.authors}
    coverUrl={book.coverUrl}
    year={book.releaseYear}
    status={book.mediaInfo?.status}
    inProgress={(book.mediaInfo?.downloadStatus ?? []).length > 0}
    canExpand
  />
);

export default AudiobookResultCard;
