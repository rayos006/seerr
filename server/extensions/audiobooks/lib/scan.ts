import { MediaStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import {
  hardcoverIdOf,
  hasFiles,
} from '@server/extensions/audiobooks/chaptarr/client';
import type { ChaptarrSettings } from '@server/extensions/audiobooks/chaptarr/types';
import AudiobookMetadata from '@server/extensions/audiobooks/entity/AudiobookMetadata';
import { getHardcoverClient } from '@server/extensions/audiobooks/hardcover/client';
import { setAudiobookDownloads } from '@server/extensions/audiobooks/lib/downloads';
import {
  snapshotFromChaptarr,
  upsertMetadata,
} from '@server/extensions/audiobooks/lib/metadata';
import { linkPlexItems } from '@server/extensions/audiobooks/lib/plex';
import {
  chaptarrFor,
  getChaptarrServers,
} from '@server/extensions/audiobooks/lib/settings';
import logger from '@server/logger';
import { And, IsNull, Like, MoreThan, Not } from 'typeorm';

export interface ScanResult {
  owned: number;
  created: number;
  madeAvailable: number;
  skippedNoHardcoverId: number;
}

/**
 * Chaptarr Scan: every book in Chaptarr with files becomes an AVAILABLE
 * audiobook `media` row (importing the existing library), and requested
 * books whose download finished flip to AVAILABLE, which completes their
 * requests and notifies the requester through the core subscribers.
 *
 * Uses only Chaptarr data, never Hardcover, so it costs no API budget.
 */
class ChaptarrScanner {
  private running = false;
  private cancelled = false;

  public status() {
    return { running: this.running };
  }

  public cancel() {
    this.cancelled = true;
  }

  public async run(): Promise<ScanResult | undefined> {
    if (this.running) return undefined;
    this.running = true;
    this.cancelled = false;
    const total: ScanResult = {
      owned: 0,
      created: 0,
      madeAvailable: 0,
      skippedNoHardcoverId: 0,
    };
    try {
      for (const server of getChaptarrServers().filter((s) => s.syncEnabled)) {
        const r = await this.scanServer(server);
        total.owned += r.owned;
        total.created += r.created;
        total.madeAvailable += r.madeAvailable;
        total.skippedNoHardcoverId += r.skippedNoHardcoverId;
      }
      logger.info('Chaptarr scan complete', { label: 'Audiobooks', ...total });
      return total;
    } catch (e) {
      logger.error('Chaptarr scan failed', {
        label: 'Audiobooks',
        errorMessage: (e as Error).message,
      });
      return undefined;
    } finally {
      this.running = false;
    }
  }

  private async scanServer(server: ChaptarrSettings): Promise<ScanResult> {
    const api = chaptarrFor(server);
    const mediaRepository = getRepository(Media);
    const result: ScanResult = {
      owned: 0,
      created: 0,
      madeAvailable: 0,
      skippedNoHardcoverId: 0,
    };

    const authors = (await api.getAuthors()).filter(
      (a) => a.id && (a.statistics?.bookFileCount ?? 0) > 0
    );

    for (const author of authors) {
      if (this.cancelled) throw new Error('Job aborted');
      const [books, fileDates] = await Promise.all([
        api.getBooksByAuthor(author.id!).then((b) => b.filter(hasFiles)),
        api.getFileDates({ authorId: author.id! }),
      ]);

      for (const book of books) {
        result.owned++;
        const hardcoverId = hardcoverIdOf(book);
        if (!hardcoverId) {
          result.skippedNoHardcoverId++;
          continue;
        }

        let media = await mediaRepository.findOne({
          where: { tmdbId: hardcoverId, mediaType: MediaType.AUDIOBOOK },
        });
        if (!media) {
          media = new Media({
            tmdbId: hardcoverId,
            mediaType: MediaType.AUDIOBOOK,
            status: MediaStatus.AVAILABLE,
            status4k: MediaStatus.UNKNOWN,
          });
          result.created++;
        } else if (media.status !== MediaStatus.AVAILABLE) {
          if (media.status === MediaStatus.BLOCKLISTED) continue;
          media.status = MediaStatus.AVAILABLE;
          result.madeAvailable++;
        }
        // "Added" is when the download was imported, like Plex's addedAt.
        // Books that were already on disk have no meaningful date, so they
        // stay out of Recently Added (null; the column defaults to now).
        media.mediaAddedAt = ((book.id && fileDates.get(book.id)) ||
          null) as Date;
        media.serviceId = server.id;
        media.externalServiceId = book.id ?? null;
        media.externalServiceSlug = book.titleSlug ?? null;
        media = await mediaRepository.save(media);

        // Chaptarr's data fills gaps only; Hardcover data from a request wins.
        const snap = snapshotFromChaptarr(hardcoverId, book, author.authorName);
        await upsertMetadata(media, snap, { onlyFillGaps: true });
      }
    }
    await this.fillMissingCovers();
    await linkPlexItems().catch((e: Error) =>
      logger.debug('Could not link audiobooks to Plex', {
        label: 'Audiobooks',
        errorMessage: e.message,
      })
    );
    return result;
  }

  /**
   * Cheap check, run every minute: requested books still downloading are
   * looked up one by one (no full scan), so a finished download shows as
   * available within a minute.
   */
  public async checkProcessing(): Promise<number> {
    if (this.running) return 0;
    const repo = getRepository(Media);
    const processing = await repo.find({
      where: {
        mediaType: MediaType.AUDIOBOOK,
        status: MediaStatus.PROCESSING,
        externalServiceId: Not(IsNull()),
      },
    });
    // Queue progress for the status badges (one call per server).
    const serverIds = new Set(processing.map((m) => m.serviceId));
    for (const server of getChaptarrServers()) {
      if (!serverIds.has(server.id)) {
        setAudiobookDownloads(server.id, []);
        continue;
      }
      try {
        setAudiobookDownloads(server.id, await chaptarrFor(server).getQueue());
      } catch (e) {
        logger.debug('Could not read the Chaptarr queue', {
          label: 'Audiobooks',
          errorMessage: (e as Error).message,
        });
      }
    }

    let done = 0;
    for (const media of processing) {
      const server = getChaptarrServers().find((s) => s.id === media.serviceId);
      if (!server || !media.externalServiceId) continue;
      try {
        const api = chaptarrFor(server);
        const book = await api.getBook(media.externalServiceId);
        if (!hasFiles(book)) continue;
        const dates = await api.getFileDates({
          bookId: media.externalServiceId,
        });
        media.status = MediaStatus.AVAILABLE;
        media.mediaAddedAt = dates.get(media.externalServiceId) ?? new Date();
        await repo.save(media);
        done++;
        logger.info('Audiobook download finished', {
          label: 'Audiobooks',
          hardcoverId: media.tmdbId,
          chaptarrBookId: media.externalServiceId,
        });
      } catch (e) {
        logger.debug('Chaptarr processing check failed', {
          label: 'Audiobooks',
          mediaId: media.id,
          errorMessage: (e as Error).message,
        });
      }
    }
    await this.linkNewToPlex();
    return done;
  }

  private lastPlexLink = 0;

  /**
   * Link books that finished in the last day but have no Plex item yet, so
   * Play on Plex/Plexamp shows up within minutes instead of at the hourly
   * scan. Plex needs a few minutes to scan the files, so retry every 5.
   */
  private async linkNewToPlex(): Promise<void> {
    if (Date.now() - this.lastPlexLink < 5 * 60_000) return;
    const waiting = await getRepository(Media).count({
      where: {
        mediaType: MediaType.AUDIOBOOK,
        status: MediaStatus.AVAILABLE,
        ratingKey: IsNull(),
        mediaAddedAt: MoreThan(new Date(Date.now() - 24 * 3600_000)),
      },
    });
    if (!waiting) return;
    this.lastPlexLink = Date.now();
    try {
      await linkPlexItems();
    } catch (e) {
      logger.debug('Plex link for new audiobooks failed', {
        label: 'Audiobooks',
        errorMessage: (e as Error).message,
      });
    }
  }

  /**
   * Books without an Audible (Amazon) or Hardcover cover, such as Goodreads
   * scans of cassette boxes, get Hardcover's audiobook cover so library cards
   * match search: one batched call per 50 books, cached for a week.
   */
  private async fillMissingCovers(): Promise<void> {
    const repo = getRepository(AudiobookMetadata);
    const missing = await repo.find({
      where: [
        { coverUrl: IsNull() },
        {
          coverUrl: And(
            Not(Like('%media-amazon.com%')),
            Not(Like('%assets.hardcover.app%'))
          ),
        },
      ],
    });
    if (missing.length === 0) return;
    try {
      const hardcover = getHardcoverClient();
      for (let i = 0; i < missing.length; i += 50) {
        const chunk = missing.slice(i, i + 50);
        const books = await hardcover.getAudiobooks(
          chunk.map((m) => m.hardcoverId)
        );
        const cover = new Map(books.map((b) => [b.id, b.coverUrl]));
        for (const meta of chunk) {
          const url = cover.get(meta.hardcoverId);
          if (url && url !== meta.coverUrl) {
            meta.coverUrl = url;
            await repo.save(meta);
          }
        }
      }
    } catch (e) {
      logger.debug('Could not fill audiobook covers from Hardcover', {
        label: 'Audiobooks',
        errorMessage: (e as Error).message,
      });
    }
  }
}

export const chaptarrScanner = new ChaptarrScanner();
