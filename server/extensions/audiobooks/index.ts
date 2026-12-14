/**
 * Rayflix audiobook extension: wiring used by server/index.ts and
 * server/datasource.ts. Core entities and subscribers use ./hooks instead.
 */
import { chaptarrScanner } from '@server/extensions/audiobooks/lib/scan';
import { scheduledJobs } from '@server/job/schedule';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import schedule from 'node-schedule';

export { default as audiobookRoutes } from '@server/extensions/audiobooks/routes';

/** Registers the Chaptarr Scan job next to the core jobs. */
export const startAudiobookJobs = (): void => {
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
};
