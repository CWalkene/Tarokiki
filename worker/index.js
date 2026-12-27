import { handleAdminRequest } from '../shared/adminApi.js';
import { handleDbBackupRequest } from '../shared/dbBackup.js';
import { handleMergeLeaderboardRequest } from '../shared/mergeLeaderboardApi.js';
import { handleNyPresenceRequest } from '../shared/nyPresenceApi.js';
import { handlePinballLeaderboardRequest } from '../shared/pinballLeaderboardApi.js';
import { handleSweeperLeaderboardRequest } from '../shared/sweeperLeaderboardApi.js';
import { handleTimeApiRequest } from '../shared/serverTime.js';
import { handleSiteConfigRequest } from '../shared/siteConfigApi.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/time') {
      return handleTimeApiRequest(request);
    }
    if (url.pathname === '/api/merge-leaderboard') {
      return handleMergeLeaderboardRequest(request, env, { platform: 'cloudflare' });
    }
    if (url.pathname === '/api/sweeper-leaderboard') {
      return handleSweeperLeaderboardRequest(request, env, { platform: 'cloudflare' });
    }
    if (url.pathname === '/api/pinball-leaderboard') {
      return handlePinballLeaderboardRequest(request, env, { platform: 'cloudflare' });
    }
    if (url.pathname === '/api/site-config') {
      return handleSiteConfigRequest(request, env);
    }
    if (url.pathname === '/api/ny-presence') {
      return handleNyPresenceRequest(request, env, { platform: 'cloudflare' });
    }
    if (url.pathname === '/api/admin') {
      return handleAdminRequest(request, env, { platform: 'cloudflare' });
    }
    if (url.pathname === '/api/backup') {
      return handleDbBackupRequest(request, env, { platform: 'cloudflare' });
    }

    return env.ASSETS.fetch(request);
  },
};
