export const TIME_API_405_HEADERS = {
  Allow: 'GET, HEAD',
  'Cache-Control': 'no-store',
};

export function isAllowedTimeMethod(method) {
  return method === 'GET' || method === 'HEAD';
}

export function getTimeApiHeaders(now) {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    Pragma: 'no-cache',
    'X-Server-Time-Ms': String(now),
  };
}

export function createServerTimeResponse(method) {
  const now = Date.now();
  const headers = getTimeApiHeaders(now);

  if (method === 'HEAD') {
    return new Response(null, { status: 200, headers });
  }

  return new Response(JSON.stringify({ now }), { status: 200, headers });
}

export function handleTimeApiRequest(request) {
  const method = request?.method ?? 'GET';
  if (!isAllowedTimeMethod(method)) {
    return new Response(null, {
      status: 405,
      headers: TIME_API_405_HEADERS,
    });
  }
  return createServerTimeResponse(method);
}
