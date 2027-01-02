import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {
  PRESENCE_TTL_SECONDS,
  isValidPresenceClientId,
} from './shared/domain/nyPresenceProtocol.js';
import {
  TIME_API_405_HEADERS,
  getTimeApiHeaders,
  isAllowedTimeMethod,
} from './shared/domain/serverTime.js';

function normalizeBase(raw?: string): string {
  if (!raw || raw === '/') return '/';
  const trimmed = raw.replace(/^\/+|\/+$/g, '');
  return `/${trimmed}/`;
}

function createServerTimeMiddleware(endpointPath: string) {
  return (
    req: { url?: string; method?: string },
    res: {
      statusCode: number;
      setHeader: (name: string, value: string) => void;
      end: (chunk?: string) => void;
    },
    next: () => void,
  ) => {
    const pathname = req.url?.split('?')[0];
    if (pathname !== endpointPath) {
      next();
      return;
    }

    const method = req.method ?? 'GET';
    if (!isAllowedTimeMethod(method)) {
      res.statusCode = 405;
      for (const [key, value] of Object.entries(TIME_API_405_HEADERS)) {
        res.setHeader(key, value);
      }
      res.end();
      return;
    }

    const now = Date.now();
    res.statusCode = 200;
    for (const [key, value] of Object.entries(getTimeApiHeaders(now))) {
      res.setHeader(key, value);
    }
    res.end(method === 'HEAD' ? undefined : JSON.stringify({ now }));
  };
}

function createPresenceDevMiddleware(endpointPath: string) {
  const activeClients = new Map<string, number>();

  const pruneAndCount = (now: number) => {
    const cutoff = now - PRESENCE_TTL_SECONDS * 1000;
    for (const [id, lastSeen] of activeClients) {
      if (lastSeen < cutoff) activeClients.delete(id);
    }
    return activeClients.size;
  };

  return (
    req: {
      url?: string;
      method?: string;
      on?: (event: string, listener: (chunk?: unknown) => void) => void;
      destroy?: () => void;
    },
    res: {
      statusCode: number;
      setHeader: (name: string, value: string) => void;
      end: (chunk?: string) => void;
    },
    next: () => void,
  ) => {
    const pathname = req.url?.split('?')[0];
    if (pathname !== endpointPath) {
      next();
      return;
    }

    const method = (req.method ?? 'GET').toUpperCase();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');

    if (method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Allow', 'GET, POST, OPTIONS');
      res.end();
      return;
    }

    if (method === 'GET') {
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          count: pruneAndCount(Date.now()),
          ttlSeconds: PRESENCE_TTL_SECONDS,
          ready: true,
        }),
      );
      return;
    }

    if (method !== 'POST' || !req.on) {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, POST, OPTIONS');
      res.end();
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      if (tooLarge) return;
      const chunkBuf =
        chunk instanceof Uint8Array
          ? Buffer.from(chunk)
          : Buffer.from(String(chunk ?? ''), 'utf8');
      totalBytes += chunkBuf.byteLength;
      if (totalBytes > 512) {
        tooLarge = true;
        res.statusCode = 413;
        res.end(JSON.stringify({ error: '请求体过大' }));
        req.destroy?.();
        return;
      }
      chunks.push(chunkBuf);
    });
    req.on('end', () => {
      if (tooLarge) return;
      try {
        const raw = Buffer.concat(chunks, totalBytes).toString('utf8');
        const body = JSON.parse(raw) as { clientId?: unknown };
        if (!isValidPresenceClientId(body?.clientId)) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: '无效的客户端标识' }));
          return;
        }
        const now = Date.now();
        activeClients.set(String(body.clientId).trim(), now);
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            count: pruneAndCount(now),
            ttlSeconds: PRESENCE_TTL_SECONDS,
            ready: true,
          }),
        );
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: '无效的请求体' }));
      }
    });
  };
}

function serverTimeApiPlugin(base: string): Plugin {
  const endpointPath = `${base}api/time`;
  const presencePath = `${base}api/ny-presence`;
  return {
    name: 'server-time-api',
    configureServer(server) {
      server.middlewares.use(createServerTimeMiddleware(endpointPath));
      server.middlewares.use(createPresenceDevMiddleware(presencePath));
    },
    configurePreviewServer(server) {
      server.middlewares.use(createServerTimeMiddleware(endpointPath));
      server.middlewares.use(createPresenceDevMiddleware(presencePath));
    },
  };
}

function spa404BasePlugin(base: string): Plugin {
  let rootDir = process.cwd();
  let outDir = 'dist';
  return {
    name: 'spa-404-base-inject',
    configResolved(config) {
      rootDir = config.root;
      outDir = config.build.outDir;
    },
    closeBundle() {
      const target = resolve(rootDir, outDir, '404.html');
      if (!existsSync(target)) return;
      const content = readFileSync(target, 'utf-8');
      if (!content.includes('__SPA_BASE_PATH__')) return;
      writeFileSync(target, content.replaceAll('__SPA_BASE_PATH__', base), 'utf-8');
    },
  };
}

const CSP_HASH_TARGETS = ['index.html', '404.html'] as const;

function extractInlineScriptHashes(html: string): string[] {
  const hashes: string[] = [];
  const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptPattern.exec(html)) !== null) {
    const attrs = match[1] ?? '';
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const typeMatch = attrs.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const scriptType = (typeMatch?.[1] ?? typeMatch?.[2] ?? typeMatch?.[3] ?? '')
      .trim()
      .toLowerCase();
    if (scriptType === 'application/json' || scriptType === 'application/ld+json') continue;
    // 遵循 HTML 规范，计算内联脚本 CSP 哈希前将 CRLF/CR 归一化为 LF
    const body = (match[2] ?? '').replace(/\r\n?/g, '\n');
    if (!body) continue;
    const digest = createHash('sha256').update(body, 'utf8').digest('base64');
    hashes.push(`sha256-${digest}`);
  }
  return hashes;
}

function parseScriptSrcHashesFromCsp(cspValue: string): Set<string> | null {
  const scriptSrc = cspValue
    .split(';')
    .map((part) => part.trim())
    .find((part) => /^script-src\s+/i.test(part));
  if (!scriptSrc) return null;

  const allowed = new Set<string>();
  const hashPattern = /'(sha256-[A-Za-z0-9+/=]+)'/g;
  let match: RegExpExecArray | null;
  while ((match = hashPattern.exec(scriptSrc)) !== null) {
    if (match[1]) allowed.add(match[1]);
  }
  return allowed;
}

function readCspScriptSrcHashes(configPath: string): Set<string> | null {
  if (!existsSync(configPath)) return null;
  try {
    const raw = JSON.parse(readFileSync(configPath, 'utf-8')) as {
      headers?: Array<{
        source?: string;
        headers?: Array<{ key?: string; value?: string }>;
      }>;
    };
    const rootRule = raw.headers?.find((entry) => entry.source === '/*');
    const cspValue = rootRule?.headers?.find(
      (header) => header.key?.toLowerCase() === 'content-security-policy',
    )?.value;
    if (!cspValue) return null;
    return parseScriptSrcHashesFromCsp(cspValue);
  } catch {
    return null;
  }
}

function readHeadersFileCspScriptSrcHashes(headersPath: string): Set<string> | null {
  if (!existsSync(headersPath)) return null;
  try {
    const lines = readFileSync(headersPath, 'utf-8').split(/\r?\n/);
    let inRootRule = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (!/^\s/.test(line)) {
        inRootRule = trimmed === '/*';
        continue;
      }
      if (!inRootRule) continue;
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx <= 0) continue;
      const key = trimmed.slice(0, colonIdx).trim().toLowerCase();
      if (key === 'content-security-policy') {
        const value = trimmed.slice(colonIdx + 1).trim();
        return parseScriptSrcHashesFromCsp(value);
      }
    }
    return null;
  } catch {
    return null;
  }
}

function cspHashCheckPlugin(base: string): Plugin {
  let rootDir = process.cwd();
  let outDir = 'dist';
  return {
    name: 'csp-hash-check',
    apply: 'build',
    configResolved(config) {
      rootDir = config.root;
      outDir = config.build.outDir;
    },
    closeBundle() {
      const sources = [
        {
          label: 'edgeone.json',
          allowed: readCspScriptSrcHashes(resolve(rootDir, 'edgeone.json')),
        },
        {
          label: 'public/_headers',
          allowed: readHeadersFileCspScriptSrcHashes(resolve(rootDir, 'public', '_headers')),
        },
      ];

      const activeSources = sources.filter(
        (item): item is { label: string; allowed: Set<string> } => item.allowed !== null,
      );
      for (const item of sources) {
        if (!item.allowed) {
          console.warn(
            `[csp-hash-check] 未能从 ${item.label} 解析出 Content-Security-Policy 的 script-src 哈希列表，已跳过该文件校验。`,
          );
        }
      }
      if (activeSources.length === 0) return;

      const scriptHashes: Array<{ file: string; hash: string }> = [];
      for (const file of CSP_HASH_TARGETS) {
        const target = resolve(rootDir, outDir, file);
        if (!existsSync(target)) continue;
        const html = readFileSync(target, 'utf-8');
        for (const hash of extractInlineScriptHashes(html)) {
          scriptHashes.push({ file, hash });
        }
      }

      for (const source of activeSources) {
        const mismatches = scriptHashes.filter((item) => !source.allowed.has(item.hash));
        if (mismatches.length === 0) continue;

        const details = mismatches.map((item) => `  - ${item.file}: '${item.hash}'`).join('\n');
        const reasonHint =
          base !== '/'
            ? `当前 VITE_BASE_PATH="${base}"（非 "/"）会改变内联脚本中的 base 路径，子路径构建产生不同哈希属正常现象，无需修改 ${source.label}。`
            : '请检查内联脚本变更，并手动同步更新 edgeone.json 与 public/_headers 中 Content-Security-Policy 的 script-src。';
        console.warn(
          `[csp-hash-check] 检测到以下构建产物的内联 <script> 哈希未包含在 ${source.label} 的 script-src 中：\n${details}\n${reasonHint}`,
        );
      }
    },
  };
}

function fontHashPlugin(): Plugin {
  let rootDir = process.cwd();
  let outDir = 'dist';
  return {
    name: 'font-content-hash',
    apply: 'build',
    configResolved(config) {
      rootDir = config.root;
      outDir = config.build.outDir;
    },
    closeBundle() {
      const fontsDir = resolve(rootDir, outDir, 'fonts');
      const indexPath = resolve(rootDir, outDir, 'index.html');
      if (!existsSync(fontsDir) || !existsSync(indexPath)) return;

      const renameMap = new Map<string, string>();
      for (const file of readdirSync(fontsDir)) {
        if (!file.endsWith('.woff2')) continue;
        if (/\.[0-9a-f]{8}\.woff2$/i.test(file)) continue;
        const fullPath = join(fontsDir, file);
        const hash = createHash('sha256').update(readFileSync(fullPath)).digest('hex').slice(0, 8);
        const hashedName = `${file.slice(0, -'.woff2'.length)}.${hash}.woff2`;
        renameSync(fullPath, join(fontsDir, hashedName));
        renameMap.set(file, hashedName);
      }

      if (renameMap.size === 0) return;

      let html = readFileSync(indexPath, 'utf-8');
      for (const [original, hashed] of renameMap) {
        html = html.replaceAll(`fonts/${original}`, `fonts/${hashed}`);
      }
      writeFileSync(indexPath, html, 'utf-8');
    },
  };
}

const resolvedBase = normalizeBase(process.env.VITE_BASE_PATH);

export default defineConfig({
  base: resolvedBase,
  plugins: [
    react(),
    tailwindcss(),
    serverTimeApiPlugin(resolvedBase),
    spa404BasePlugin(resolvedBase),
    cspHashCheckPlugin(resolvedBase),
    fontHashPlugin(),
  ],
  build: {
    outDir: 'dist',
    assetsInlineLimit: 4096,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/.test(
              id,
            )
          ) {
            return 'vendor-react';
          }
        },
      },
    },
  },
});
