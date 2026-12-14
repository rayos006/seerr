import Image from 'next/image';

/**
 * Audiobook covers are near-square. Drawn contained on a blurred copy of
 * itself so they sit in the same 2:3 slots as movie/series posters.
 */
const AudiobookCover = ({
  src,
  alt = '',
  className = '',
}: {
  src?: string | null;
  alt?: string;
  className?: string;
}) => {
  const url = src || '/images/seerr_poster_not_found_logo_top.png';
  return (
    <div
      className={`absolute inset-0 overflow-hidden bg-gray-800 ${className}`}
    >
      {src && (
        <Image
          unoptimized
          src={url}
          alt=""
          fill
          aria-hidden
          className="scale-125 object-cover opacity-50 blur-xl"
        />
      )}
      <Image
        unoptimized
        src={url}
        alt={alt}
        fill
        className={src ? 'object-contain' : 'object-cover'}
      />
    </div>
  );
};

export default AudiobookCover;
