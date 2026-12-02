import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { scanUrlServer } from './src/server/commentFetcher.js';

function attachScanMiddleware(middlewares) {
  middlewares.use(async (req, res, next) => {
    const pathname = (req.url || '').split('?')[0];
    const isScanRoute = pathname === '/api/scan' || pathname === '/SearchCM_PJ/api/scan';
    if (!isScanRoute || req.method !== 'POST') {
      return next();
    }

    try {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const body = rawBody ? JSON.parse(rawBody) : {};
      const result = await scanUrlServer(body.url || '');

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ handled: true, ...result }));
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          handled: true,
          status: 'error',
          comments: [],
          message: err?.message || 'เกิดข้อผิดพลาดที่ Local API /api/scan',
        })
      );
    }
  });
}

function commentTrackApiPlugin() {
  return {
    name: 'commenttrack-api-plugin',
    configureServer(server) {
      attachScanMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachScanMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), commentTrackApiPlugin()],
  base: '/SearchCM_PJ/',
});
