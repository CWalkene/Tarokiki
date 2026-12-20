import { handleAdminRequest } from '../shared/adminApi.js';
import { handleMergeLeaderboardRequest } from '../shared/mergeLeaderboardApi.js';
import { handleTimeApiRequest } from '../shared/serverTime.js';
import { handleSiteConfigRequest } from '../shared/siteConfigApi.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/time' || url.pathname.endsWith('/api/time')) {
      return handleTimeApiRequest(request);
    }
    if (
      url.pathname === '/api/merge-leaderboard' ||
      url.pathname.endsWith('/api/merge-leaderboard')
    ) {
      return handleMergeLeaderboardRequest(request, env, { platform: 'cloudflare' });
    }
    if (url.pathname === '/api/site-config' || url.pathname.endsWith('/api/site-config')) {
      return handleSiteConfigRequest(request, env);
    }
    if (url.pathname === '/api/admin' || url.pathname.endsWith('/api/admin')) {
      return handleAdminRequest(request, env, { platform: 'cloudflare' });
    }

    return env.ASSETS.fetch(request);
  },
};
