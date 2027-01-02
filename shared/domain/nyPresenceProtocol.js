export const PRESENCE_TTL_SECONDS = 100;
const CLIENT_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

export function isValidPresenceClientId(value) {
  return typeof value === 'string' && CLIENT_ID_RE.test(value.trim());
}
