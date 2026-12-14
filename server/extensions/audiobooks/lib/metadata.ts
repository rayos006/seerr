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

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim() : undefined;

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
  const series = (book.seriesTitle as string | undefined)?.split(';')[0];
  return {
    hardcoverId,
    title: book.title,
    subtitle: null,
    authors: authorName ? [authorName] : [],
    narrators: narrators.filter(Boolean),
    coverUrl:
      images.find((i) => i.coverType === 'cover')?.remoteUrl ??
      images[0]?.remoteUrl ??
      null,
    asin: str(book.audibleASIN) ?? str(book.asin) ?? null,
    durationSeconds: minutes ? Math.round(minutes * 60) : null,
    seriesName: str(series) ?? null,
    seriesPosition: null,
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
          isEmpty(existing[k as keyof AudiobookMetadata]))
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
