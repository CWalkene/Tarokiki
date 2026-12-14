import { handleTimeApiRequest } from '../../shared/serverTime.js';

export function onRequest(context) {
  return handleTimeApiRequest(context?.request);
}

export default onRequest;
