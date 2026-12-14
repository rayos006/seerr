import AudiobookSlider from '@app/extensions/audiobooks/AudiobookSlider';

/** "Audiobooks" row above the TMDB search results. */
const AudiobookSearchRow = ({ query }: { query?: string | string[] }) => {
  const q = (Array.isArray(query) ? query[0] : query)?.trim() ?? '';
  // The server ignores queries under 3 characters; don't even ask.
  if (q.length < 3) return null;
  return (
    <div className="mb-8">
      <AudiobookSlider
        sliderKey="search-audiobooks"
        title="Audiobooks"
        url={`/api/v1/audiobook/search?query=${encodeURIComponent(q)}`}
        hideEmpty
      />
    </div>
  );
};

export default AudiobookSearchRow;
