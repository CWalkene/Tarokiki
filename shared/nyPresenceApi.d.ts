export declare const PRESENCE_TTL_SECONDS: number;
export declare function isValidPresenceClientId(value: unknown): value is string;
export declare function handleNyPresenceRequest(
  request?: Request | null,
  env?: Record<string, string | undefined> | null,
  options?: { platform?: 'edgeone' | 'cloudflare' },
): Promise<Response>;
