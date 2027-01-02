import { handleAdminRequest } from '../shared/server/adminApi.js';
import { handleDbBackupRequest } from '../shared/server/dbBackup.js';
import { handleMergeLeaderboardRequest } from '../shared/server/mergeLeaderboardApi.js';
import { handleNyPresenceRequest } from '../shared/server/nyPresenceApi.js';
import { handlePinballLeaderboardRequest } from '../shared/server/pinballLeaderboardApi.js';
import { handleSweeperLeaderboardRequest } from '../shared/server/sweeperLeaderboardApi.js';
import { handleTimeApiRequest } from '../shared/domain/serverTime.js';
import { handleSiteConfigRequest } from '../shared/server/siteConfigApi.js';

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
