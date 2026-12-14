import useCoverSrc from '@app/extensions/audiobooks/useCoverSrc';
import Image from 'next/image';

/**
 * Audiobook art is drawn in a centred square over a blurred, darkened copy
 * of itself, so every card looks the same whether the source is a square
 * audiobook cover or a tall print cover (the fallback).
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
  src = useCoverSrc(src);
  if (!src) {
    return (
      <div className={`absolute inset-0 bg-gray-800 ${className}`}>
        <Image
          unoptimized
          src="/images/seerr_poster_not_found_logo_top.png"
          alt={alt}
          fill
          className="object-cover"
        />
      </div>
    );
  }
  return (
    <div
      className={`absolute inset-0 overflow-hidden bg-gray-900 ${className}`}
    >
      <Image
        unoptimized
        src={src}
        alt=""
        fill
        aria-hidden
        className="scale-150 object-cover opacity-70 blur-2xl brightness-75"
      />
      <div className="absolute inset-x-0 top-1/2 aspect-square -translate-y-1/2">
        <Image
          unoptimized
          src={src}
          alt={alt}
          fill
          className="object-contain drop-shadow-lg"
        />
      </div>
    </div>
  );
};

export default AudiobookCover;
