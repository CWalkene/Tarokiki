/** 静态托管尚未挂载 /api/* 时可能返回 SPA 的 HTML 200 页，这里严格校验 JSON Content-Type */
export function isJsonResponse(res: Response): boolean {
  const contentType = res.headers.get('content-type') || '';
  return contentType.toLowerCase().includes('application/json');
}
