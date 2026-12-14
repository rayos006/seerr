import Header from '@app/components/Common/Header';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import AudiobookCard from '@app/extensions/audiobooks/AudiobookCard';
import type { AudiobookResultsPage } from '@app/extensions/audiobooks/types';
import { useRouter } from 'next/router';
import { useEffect, useRef } from 'react';
import useSWRInfinite from 'swr/infinite';

const LISTS = {
  trending: 'Trending',
  popular: 'Popular',
  new: 'New Releases',
} as const;
type List = keyof typeof LISTS;

/** /discover/audiobooks: grid with Trending / Popular / New tabs. */
const DiscoverAudiobooks = () => {
  const router = useRouter();
  const list: List =
    (router.query.list as List) in LISTS
      ? (router.query.list as List)
      : 'trending';

  const { data, error, size, setSize, isValidating } =
    useSWRInfinite<AudiobookResultsPage>(
      (index, previous) =>
        previous && previous.page >= previous.totalPages
          ? null
          : `/api/v1/audiobook/discover/${list}?page=${index + 1}`,
      { revalidateFirstPage: false, revalidateOnFocus: false }
    );

  const books = data?.flatMap((p) => p.results) ?? [];
  const last = data?.[data.length - 1];
  const reachedEnd = !!last && last.page >= last.totalPages;

  // Infinite scroll, like the TMDB discover pages.
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && !isValidating && !reachedEnd) {
        setSize(size + 1);
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [isValidating, reachedEnd, setSize, size]);

  return (
    <>
      <PageTitle title={`${LISTS[list]} Audiobooks`} />
      <div className="mb-5 mt-1">
        <Header>{`${LISTS[list]} Audiobooks`}</Header>
      </div>
      <div className="mb-6 flex gap-2">
        {(Object.keys(LISTS) as List[]).map((key) => (
          <button
            key={key}
            onClick={() =>
              router.replace({ query: { list: key } }, undefined, {
                shallow: true,
              })
            }
            className={`rounded-full px-4 py-1 text-sm font-medium transition ${
              key === list
                ? 'bg-indigo-600 text-white'
                : 'bg-gray-800 text-gray-300 hover:bg-gray-700'
            }`}
          >
            {LISTS[key]}
          </button>
        ))}
      </div>
      {error && (
        <div className="text-gray-400">
          Audiobooks are unavailable right now. Try again later.
        </div>
      )}
      <ul className="cards-vertical">
        {books.map((book) => (
          <li key={`${list}-${book.id}`}>
            <AudiobookCard
              id={book.id}
              title={book.title}
              authors={book.authors}
              coverUrl={book.coverUrl}
              year={book.releaseYear}
              status={book.mediaInfo?.status}
              canExpand
            />
          </li>
        ))}
      </ul>
      {!data && !error && <LoadingSpinner />}
      <div ref={sentinel} className="h-8" />
    </>
  );
};

export default DiscoverAudiobooks;
