import { handleAdminRequest } from '../../shared/server/adminApi.js';

export function onRequest(context) {
  return handleAdminRequest(context?.request, context?.env, { platform: 'edgeone' });
}

export default onRequest;
