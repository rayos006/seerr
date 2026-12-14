/**
 * Narrows a media type to the TMDB ones for core components that only ever
 * receive movies and series (audiobooks are routed to extension components
 * by their parents before reaching them).
 */
export const tmdbType = <T extends string>(type: T): Exclude<T, 'audiobook'> =>
  type as Exclude<T, 'audiobook'>;
