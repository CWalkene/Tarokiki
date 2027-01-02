import { handlePinballLeaderboardRequest } from '../../shared/server/pinballLeaderboardApi.js';

export function onRequest(context) {
  return handlePinballLeaderboardRequest(context?.request, context?.env, { platform: 'edgeone' });
}

export default onRequest;
