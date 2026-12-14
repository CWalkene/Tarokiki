import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {
  TIME_API_405_HEADERS,
  getTimeApiHeaders,
  isAllowedTimeMethod,
} from './shared/serverTime.js';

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

function serverTimeApiPlugin(base: string): Plugin {
  const endpointPath = `${base}api/time`;
  return {
    name: 'server-time-api',
    configureServer(server) {
      server.middlewares.use(createServerTimeMiddleware(endpointPath));
    },
    configurePreviewServer(server) {
      server.middlewares.use(createServerTimeMiddleware(endpointPath));
    },
  };
}

function spa404BasePlugin(base: string): Plugin {
  let outDir = 'dist';
  return {
    name: 'spa-404-base-inject',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const target = resolve(outDir, '404.html');
      if (!existsSync(target)) return;
      const content = readFileSync(target, 'utf-8');
      if (!content.includes('__SPA_BASE_PATH__')) return;
      writeFileSync(target, content.replaceAll('__SPA_BASE_PATH__', base), 'utf-8');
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
