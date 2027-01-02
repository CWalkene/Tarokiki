export declare const TIME_API_405_HEADERS: Readonly<Record<string, string>>;
export declare function isAllowedTimeMethod(method: string): boolean;
export declare function getTimeApiHeaders(now: number): Record<string, string>;
export declare function createServerTimeResponse(method: string): Response;
export declare function handleTimeApiRequest(request?: { method?: string } | null): Response;
