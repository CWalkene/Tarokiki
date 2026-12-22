import { handleDbBackupRequest } from '../../shared/dbBackup.js';

export function onRequest(context) {
  return handleDbBackupRequest(context?.request, context?.env, { platform: 'edgeone' });
}

export default onRequest;
