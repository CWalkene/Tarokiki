import { handleMergeLeaderboardRequest } from '../../shared/mergeLeaderboardApi.js';

export function onRequest(context) {
  return handleMergeLeaderboardRequest(context?.request, context?.env);
}

export default onRequest;
