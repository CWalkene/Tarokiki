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

export function onRequest(context) {
  const method = context?.request?.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response(null, {
      status: 405,
      headers: {
        Allow: 'GET, HEAD',
        'Cache-Control': 'no-store',
      },
    });
  }
  return createTimeResponse(method);
}

export default onRequest;
