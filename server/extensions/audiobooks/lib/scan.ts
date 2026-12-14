import { MediaStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import {
  hardcoverIdOf,
  hasFiles,
} from '@server/extensions/audiobooks/chaptarr/client';
import type { ChaptarrSettings } from '@server/extensions/audiobooks/chaptarr/types';
import {
  snapshotFromChaptarr,
  upsertMetadata,
} from '@server/extensions/audiobooks/lib/metadata';
import {
  chaptarrFor,
  getChaptarrServers,
} from '@server/extensions/audiobooks/lib/settings';
import logger from '@server/logger';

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

    // The first scan imports the existing library: those books are not
    // "recently added". After that, new books get mediaAddedAt so they show
    // in the Recently Added slider.
    const initialImport =
      (await mediaRepository.count({
        where: {
          mediaType: MediaType.AUDIOBOOK,
          status: MediaStatus.AVAILABLE,
        },
      })) === 0;

    const authors = (await api.getAuthors()).filter(
      (a) => a.id && (a.statistics?.bookFileCount ?? 0) > 0
    );

    for (const author of authors) {
      if (this.cancelled) throw new Error('Job aborted');
      const books = (await api.getBooksByAuthor(author.id!)).filter(hasFiles);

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
            mediaAddedAt: initialImport ? undefined : new Date(),
          });
          result.created++;
        } else if (media.status !== MediaStatus.AVAILABLE) {
          if (media.status === MediaStatus.BLOCKLISTED) continue;
          media.status = MediaStatus.AVAILABLE;
          media.mediaAddedAt = new Date();
          result.madeAvailable++;
        }
        media.serviceId = server.id;
        media.externalServiceId = book.id ?? null;
        media.externalServiceSlug = book.titleSlug ?? null;
        media = await mediaRepository.save(media);

        // Chaptarr's data fills gaps only; Hardcover data from a request wins.
        const snap = snapshotFromChaptarr(hardcoverId, book, author.authorName);
        await upsertMetadata(media, snap, { onlyFillGaps: true });
      }
    }
    return result;
  }
}

export const chaptarrScanner = new ChaptarrScanner();
