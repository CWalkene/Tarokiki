import { handleMergeLeaderboardRequest } from '../../shared/mergeLeaderboardApi.js';

export function onRequest(context) {
  return handleMergeLeaderboardRequest(context?.request, context?.env, { platform: 'edgeone' });
}

export default onRequest;
