import { getRepository } from '@server/datasource';
import type Media from '@server/entity/Media';
import type { ChaptarrBook } from '@server/extensions/audiobooks/chaptarr/types';
import { AudiobookMetadata } from '@server/extensions/audiobooks/entity/AudiobookMetadata';
import type { HardcoverBookDetail } from '@server/extensions/audiobooks/hardcover/types';
import type { EntityManager } from 'typeorm';

export type MetadataSnapshot = Omit<
  AudiobookMetadata,
  'id' | 'media' | 'updatedAt'
>;

export const snapshotFromHardcover = (
  book: HardcoverBookDetail
): MetadataSnapshot => ({
  hardcoverId: book.id,
  title: book.title,
  subtitle: book.subtitle ?? null,
  authors: book.authors,
  narrators: book.audiobook?.narrators ?? [],
  coverUrl: book.audiobook?.coverUrl ?? book.coverUrl ?? null,
  asin: book.audiobook?.asin ?? null,
  durationSeconds: book.audiobook?.durationSeconds ?? null,
  seriesName: book.series[0]?.name ?? null,
  seriesPosition: book.series[0]?.position ?? null,
  releaseYear: book.releaseYear ?? null,
});

/**
 * Chaptarr series labels are noisy ("Harry Potter Korean Split-Volume
 * Paperback #1, Part 1 of 2", "Dune Universe #14"). Take the part before the
 * first comma of each label and prefer the shortest series name.
 */
export const mainSeries = (
  labels: string[]
): { name: string; position?: number } | undefined =>
  labels
    .map((l) => /^(.+?)\s*#\s*([\d.]+)/.exec(l.split(',')[0].trim()))
    .filter((m): m is RegExpExecArray => !!m && !!m[1].trim())
    .map((m) => ({ name: m[1].trim(), position: Number(m[2]) }))
    .sort((a, b) => a.name.length - b.name.length)[0];

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim() : undefined;

/**
 * Cover URL worth showing: Goodreads thumbnails (`._SX50_`) are asked for
 * at full size, "no photo" placeholders are dropped.
 */
export const usableCover = (url?: string | null): string | null => {
  if (!url || /\/nophoto\//.test(url)) return null;
  return url.replace(/\._S[XY]\d+_(?=\.\w+$)/, '');
};

/** Snapshot built only from Chaptarr's own data (no Hardcover calls). */
export const snapshotFromChaptarr = (
  hardcoverId: number,
  book: ChaptarrBook,
  authorName?: string
): MetadataSnapshot => {
  const images =
    (book.images as { coverType?: string; remoteUrl?: string }[]) ?? [];
  const narrators = (book.narratorNames as string[] | undefined) ?? [];
  const minutes = book.durationMinutes as number | undefined;
  const release = str(book.releaseDate);
  const series = mainSeries(
    (book.seriesLabels as string[] | undefined) ??
      String(book.seriesTitle ?? '').split(';')
  );
  return {
    hardcoverId,
    title: book.title,
    subtitle: null,
    authors: authorName ? [authorName] : [],
    narrators: narrators.filter(Boolean),
    coverUrl: usableCover(
      images.find((i) => i.coverType === 'cover')?.remoteUrl ??
        images[0]?.remoteUrl
    ),
    asin: str(book.audibleASIN) ?? str(book.asin) ?? null,
    durationSeconds: minutes ? Math.round(minutes * 60) : null,
    seriesName: series?.name ?? null,
    seriesPosition: series?.position ?? null,
    releaseYear: release ? Number(release.slice(0, 4)) || null : null,
    chaptarrBookId: book.id ?? null,
    chaptarrAuthorId: book.authorId ?? null,
  };
};

const isEmpty = (v: unknown) =>
  v === undefined || v === null || (Array.isArray(v) && v.length === 0);

/**
 * Create or update the snapshot for `media`. Undefined fields in `data` are
 * left alone. With `onlyFillGaps`, existing values are kept and only empty
 * ones are filled (Chaptarr refreshes must not overwrite Hardcover data),
 * except the Chaptarr ids, which always update.
 */
export const upsertMetadata = async (
  media: Media,
  data: Partial<MetadataSnapshot>,
  {
    onlyFillGaps = false,
    manager,
  }: { onlyFillGaps?: boolean; manager?: EntityManager } = {}
): Promise<AudiobookMetadata> => {
  const repo = manager
    ? manager.getRepository(AudiobookMetadata)
    : getRepository(AudiobookMetadata);
  const existing = await repo.findOne({
    where: { media: { id: media.id } },
  });
  const clean = Object.fromEntries(
    Object.entries(data).filter(
      ([k, v]) =>
        v !== undefined &&
        (!onlyFillGaps ||
          !existing ||
          k === 'chaptarrBookId' ||
          k === 'chaptarrAuthorId' ||
          isEmpty(existing[k as keyof AudiobookMetadata]) ||
          // a thumbnail or placeholder counts as a gap
          (k === 'coverUrl' &&
            usableCover(existing.coverUrl) !== existing.coverUrl))
    )
  ) as Partial<MetadataSnapshot>;

  if (existing) {
    Object.assign(existing, clean);
    return repo.save(existing);
  }
  return repo.save(
    new AudiobookMetadata({
      authors: [],
      narrators: [],
      title: `Book ${media.tmdbId}`,
      hardcoverId: media.tmdbId,
      ...clean,
      media,
    })
  );
};

export const getMetadata = (hardcoverId: number) =>
  getRepository(AudiobookMetadata).findOne({
    where: { hardcoverId },
    relations: { media: true },
  });
