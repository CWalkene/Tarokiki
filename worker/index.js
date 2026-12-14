import { handleTimeApiRequest } from '../shared/serverTime.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/time' || url.pathname.endsWith('/api/time')) {
      return handleTimeApiRequest(request);
    }

    return env.ASSETS.fetch(request);
  },
};
