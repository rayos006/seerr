import AudiobookSlider from '@app/extensions/audiobooks/AudiobookSlider';

/** Audiobook rows on the Discover home page. */
const AudiobookDiscoverSliders = () => (
  <>
    <AudiobookSlider
      sliderKey="audiobooks-trending"
      title="Trending Audiobooks"
      url="/api/v1/audiobook/discover/trending"
      linkUrl="/discover/audiobooks?list=trending"
    />
    <AudiobookSlider
      sliderKey="audiobooks-new"
      title="New Audiobooks"
      url="/api/v1/audiobook/discover/new"
      linkUrl="/discover/audiobooks?list=new"
    />
  </>
);

export default AudiobookDiscoverSliders;
