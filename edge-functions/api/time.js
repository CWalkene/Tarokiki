import { handleTimeApiRequest } from '../../shared/domain/serverTime.js';

export function onRequest(context) {
  return handleTimeApiRequest(context?.request);
}

export default onRequest;
