function createTimeResponse(method) {
  const now = Date.now();
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    Pragma: 'no-cache',
    'X-Server-Time-Ms': String(now),
  };

  if (method === 'HEAD') {
    return new Response(null, { status: 200, headers });
  }

  return new Response(JSON.stringify({ now }), { status: 200, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/time') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response(null, {
          status: 405,
          headers: {
            Allow: 'GET, HEAD',
            'Cache-Control': 'no-store',
          },
        });
      }
      return createTimeResponse(request.method);
    }

    return env.ASSETS.fetch(request);
  },
};
