import { handleMergeLeaderboardRequest } from '../../shared/server/mergeLeaderboardApi.js';

export function onRequest(context) {
  return handleMergeLeaderboardRequest(context?.request, context?.env, { platform: 'edgeone' });
}

export default onRequest;
