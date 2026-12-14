import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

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
    if (method !== 'GET' && method !== 'HEAD') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, HEAD');
      res.setHeader('Cache-Control', 'no-store');
      res.end();
      return;
    }

    const now = Date.now();
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Server-Time-Ms', String(now));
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

const resolvedBase = normalizeBase(process.env.VITE_BASE_PATH);

export default defineConfig({
  base: resolvedBase,
  plugins: [react(), tailwindcss(), serverTimeApiPlugin(resolvedBase)],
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
