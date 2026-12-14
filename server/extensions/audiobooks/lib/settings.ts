import ChaptarrAPI, {
  chaptarrUrl,
} from '@server/extensions/audiobooks/chaptarr/client';
import type { ChaptarrSettings } from '@server/extensions/audiobooks/chaptarr/types';
import { getSettings } from '@server/lib/settings';

export const getChaptarrServers = (): ChaptarrSettings[] =>
  getSettings().chaptarr ?? [];

/** The server requests go to: the default one, else the first. */
export const getDefaultChaptarr = (): ChaptarrSettings | undefined => {
  const servers = getChaptarrServers();
  return servers.find((s) => s.isDefault) ?? servers[0];
};

export const chaptarrFor = (server: ChaptarrSettings): ChaptarrAPI =>
  ChaptarrAPI.fromSettings(server);

/** Link to a book in Chaptarr's web UI. */
export const chaptarrBookUrl = (
  server: ChaptarrSettings,
  titleSlug: string
): string =>
  server.externalUrl
    ? `${server.externalUrl.replace(/\/$/, '')}/book/${titleSlug}`
    : chaptarrUrl(server, `/book/${titleSlug}`);
