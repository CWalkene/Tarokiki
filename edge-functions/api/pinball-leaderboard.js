import { handlePinballLeaderboardRequest } from '../../shared/pinballLeaderboardApi.js';

export function onRequest(context) {
  return handlePinballLeaderboardRequest(context?.request, context?.env, { platform: 'edgeone' });
}

export default onRequest;
