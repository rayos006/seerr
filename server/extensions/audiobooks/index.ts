/**
 * Rayflix audiobook extension: wiring used by server/index.ts and
 * server/datasource.ts. Core entities and subscribers use ./hooks instead.
 */
import { getHardcoverClient } from '@server/extensions/audiobooks/hardcover/client';
import { chaptarrScanner } from '@server/extensions/audiobooks/lib/scan';
import { scheduledJobs } from '@server/job/schedule';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import schedule from 'node-schedule';

export { default as audiobookRoutes } from '@server/extensions/audiobooks/routes';

/** Registers the Chaptarr Scan job next to the core jobs. */
export const startAudiobookJobs = (): void => {
  // Create the Hardcover client now so its cache shows in Jobs & Cache.
  try {
    getHardcoverClient();
  } catch {
    // no HARDCOVER_API_TOKEN: audiobook search is off
  }
  const cron = getSettings().jobs['chaptarr-scan'].schedule;
  scheduledJobs.push({
    id: 'chaptarr-scan',
    name: 'Chaptarr Scan',
    type: 'process',
    interval: 'minutes',
    cronSchedule: cron,
    job: schedule.scheduleJob(cron, () => {
      logger.info('Starting scheduled job: Chaptarr Scan', { label: 'Jobs' });
      chaptarrScanner.run();
    }),
    running: () => chaptarrScanner.status().running,
    cancelFn: () => chaptarrScanner.cancel(),
  });
  // Finished downloads: one small Chaptarr call per downloading book.
  schedule.scheduleJob('30 * * * * *', () => {
    chaptarrScanner.checkProcessing();
  });
};
