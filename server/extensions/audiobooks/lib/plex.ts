import PlexAPI from '@server/api/plexapi';
import { MediaType } from '@server/constants/media';
import { MediaServerType } from '@server/constants/server';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { User } from '@server/entity/User';
import AudiobookMetadata from '@server/extensions/audiobooks/entity/AudiobookMetadata';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';

export interface PlexAlbum {
  ratingKey: string;
  title: string;
  parentTitle?: string;
  addedAt?: number;
}

/** PlexAPI plus album listing for music-type (audiobook) libraries. */
class AudiobookPlexAPI extends PlexAPI {
  public async getMusicSections(): Promise<{ key: string; title: string }[]> {
    const res = await this.get<{
      MediaContainer: {
        Directory?: { key: string; title: string; type: string }[];
      };
    }>('/library/sections');
    return (res.MediaContainer.Directory ?? []).filter(
      (d) => d.type === 'artist'
    );
  }

  public async getAlbums(sectionKey: string): Promise<PlexAlbum[]> {
    const albums: PlexAlbum[] = [];
    for (let start = 0; ; start += 500) {
      const res = await this.get<{
        MediaContainer: { totalSize?: number; Metadata?: PlexAlbum[] };
      }>(`/library/sections/${sectionKey}/all?type=9`, {
        headers: {
          'X-Plex-Container-Start': `${start}`,
          'X-Plex-Container-Size': '500',
        },
      });
      const page = res.MediaContainer.Metadata ?? [];
      albums.push(...page);
      if (page.length < 500) return albums;
    }
  }
}

/** Lowercase words only, without subtitles, editions or "(Unabridged)". */
export const normalizeTitle = (title: string): string =>
  title
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .split(/[:—]| - /)[0]
    .replace(/^(the|a|an)\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const surname = (name: string): string =>
  name.toLowerCase().split(/\s+/).filter(Boolean).pop() ?? '';

/**
 * Best Plex album for a book: same normalized title, preferring one whose
 * artist (author in most audiobook setups) shares the author's surname.
 */
export const matchAlbum = (
  albums: Map<string, PlexAlbum[]>,
  title: string,
  authors: string[]
): PlexAlbum | undefined => {
  const candidates = albums.get(normalizeTitle(title)) ?? [];
  if (candidates.length <= 1) return candidates[0];
  const names = authors.map(surname).filter(Boolean);
  return (
    candidates.find((a) =>
      names.some((n) => (a.parentTitle ?? '').toLowerCase().includes(n))
    ) ?? candidates[0]
  );
};

/**
 * Link audiobooks to their Plex items (media.ratingKey), which gives them
 * the same "Play on Plex" link as movies and series. Plex-only; a few calls
 * per scan (sections + albums per music library).
 */
export const linkPlexItems = async (): Promise<number> => {
  const settings = getSettings();
  if (settings.main.mediaServerType !== MediaServerType.PLEX) return 0;

  const admin = await getRepository(User).findOne({
    select: { id: true, plexToken: true },
    where: { id: 1 },
  });
  if (!admin?.plexToken) return 0;

  const plex = new AudiobookPlexAPI({ plexToken: admin.plexToken });
  const sections = await plex.getMusicSections();
  const byTitle = new Map<string, PlexAlbum[]>();
  for (const section of sections) {
    for (const album of await plex.getAlbums(section.key)) {
      const key = normalizeTitle(album.title);
      byTitle.set(key, [...(byTitle.get(key) ?? []), album]);
    }
  }
  if (byTitle.size === 0) return 0;

  const mediaRepo = getRepository(Media);
  const metas = await getRepository(AudiobookMetadata).find({
    relations: { media: true },
  });
  let linked = 0;
  for (const meta of metas) {
    const media = meta.media;
    if (!media || media.mediaType !== MediaType.AUDIOBOOK) continue;
    const album = matchAlbum(byTitle, meta.title, meta.authors);
    const ratingKey = album?.ratingKey ?? null;
    if (ratingKey && media.ratingKey !== ratingKey) {
      media.ratingKey = ratingKey;
      await mediaRepo.save(media);
      linked++;
    }
  }
  logger.debug('Linked audiobooks to Plex', {
    label: 'Audiobooks',
    sections: sections.map((s) => s.title),
    albums: [...byTitle.values()].reduce((n, a) => n + a.length, 0),
    linked,
  });
  return linked;
};
