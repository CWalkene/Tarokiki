import { handleNyPresenceRequest } from '../../shared/server/nyPresenceApi.js';

export function onRequest(context) {
  return handleNyPresenceRequest(context?.request, context?.env, { platform: 'edgeone' });
}

export default onRequest;
