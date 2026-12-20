import { handleSiteConfigRequest } from '../../shared/siteConfigApi.js';

export function onRequest(context) {
  return handleSiteConfigRequest(context?.request, context?.env);
}

export default onRequest;
