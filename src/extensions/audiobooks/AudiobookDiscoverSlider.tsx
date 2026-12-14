import AudiobookSlider from '@app/extensions/audiobooks/AudiobookSlider';
import { DiscoverSliderType } from '@server/constants/discover';

const LISTS = {
  [DiscoverSliderType.AUDIOBOOK_TRENDING]: {
    title: 'Trending Audiobooks',
    list: 'trending',
  },
  [DiscoverSliderType.AUDIOBOOK_NEW]: { title: 'New Audiobooks', list: 'new' },
} as const;

type AudiobookSliderType = keyof typeof LISTS;

const isAudiobookSlider = (type?: number): type is AudiobookSliderType =>
  type !== undefined && type in LISTS;

/** Title for the Discover editor. */
export const audiobookSliderTitle = (type?: number): string =>
  isAudiobookSlider(type) ? LISTS[type].title : 'Audiobooks';

/** One built-in audiobook row on Discover (movable/hideable like the rest). */
const AudiobookDiscoverSlider = ({ type }: { type: number }) => {
  if (!isAudiobookSlider(type)) return null;
  const { title, list } = LISTS[type];
  return (
    <AudiobookSlider
      sliderKey={`audiobooks-${list}`}
      title={title}
      url={`/api/v1/audiobook/discover/${list}`}
      linkUrl={`/discover/audiobooks?list=${list}`}
    />
  );
};

export default AudiobookDiscoverSlider;
