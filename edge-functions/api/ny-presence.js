import { handleNyPresenceRequest } from '../../shared/nyPresenceApi.js';

export function onRequest(context) {
  return handleNyPresenceRequest(context?.request, context?.env, { platform: 'edgeone' });
}

export default onRequest;
