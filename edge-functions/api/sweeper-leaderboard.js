import { handleSweeperLeaderboardRequest } from '../../shared/server/sweeperLeaderboardApi.js';

export function onRequest(context) {
  return handleSweeperLeaderboardRequest(context?.request, context?.env, { platform: 'edgeone' });
}

export default onRequest;
