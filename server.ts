import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_UPSTREAM = 'https://api.unmobileposmm.top';

function resolveUpstreamOrigin(): string {
  const raw = String(process.env.UPSTREAM_API_URL || process.env.VITE_API_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (!raw) return DEFAULT_UPSTREAM;
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))
    ) {
      return parsed.origin;
    }
  } catch {
    // ignore invalid env value and fall back to default
  }
  return DEFAULT_UPSTREAM;
}

const UPSTREAM_ORIGIN = resolveUpstreamOrigin();

interface OpTarget {
  method: 'GET' | 'POST';
  path: string;
}

const GATEWAY_OPS: Record<string, OpTarget> = {
  a01: { method: 'POST', path: '/api/login' },
  a02: { method: 'POST', path: '/api/register' },
  a03: { method: 'POST', path: '/api/check-status' },
  a04: { method: 'POST', path: '/api/change-password' },
  b01: { method: 'POST', path: '/api/branches/data' },
  f01: { method: 'POST', path: '/api/join-cashier' },
  f02: { method: 'POST', path: '/api/join-manager' },
  f03: { method: 'GET', path: '/api/cashiers' },
  f04: { method: 'GET', path: '/api/managers' },
  f05: { method: 'POST', path: '/api/toggle-manager-status' },
  f06: { method: 'POST', path: '/api/remove-manager' },
  f07: { method: 'POST', path: '/api/remove-cashier' },
  s01: { method: 'POST', path: '/api/sync/upload-product-image' },
  s02: { method: 'POST', path: '/api/sync/delete-product-image' },
  s03: { method: 'POST', path: '/api/sync/groups' },
  s04: { method: 'POST', path: '/api/sync/delete-group' },
  s05: { method: 'POST', path: '/api/sync/units' },
  s06: { method: 'POST', path: '/api/sync/delete-unit' },
  s07: { method: 'POST', path: '/api/sync/payments' },
  s08: { method: 'POST', path: '/api/sync/delete-payment' },
  s09: { method: 'POST', path: '/api/sync/customers' },
  s10: { method: 'POST', path: '/api/sync/delete-customer' },
  s11: { method: 'POST', path: '/api/sync/suppliers' },
  s12: { method: 'POST', path: '/api/sync/delete-supplier' },
  s13: { method: 'POST', path: '/api/sync/expenses' },
  s14: { method: 'POST', path: '/api/sync/delete-expense' },
  s15: { method: 'POST', path: '/api/sync/stock-adjustments' },
  s16: { method: 'POST', path: '/api/sync/products' },
  s17: { method: 'POST', path: '/api/sync/delete-product' },
  s18: { method: 'POST', path: '/api/sync/adjust-stock' },
  s19: { method: 'POST', path: '/api/sync/voucher' },
  s20: { method: 'POST', path: '/api/sync/vouchers' },
  s21: { method: 'POST', path: '/api/sync/delete-voucher' },
  s22: { method: 'POST', path: '/api/sync/pull' },
};

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '6mb' }));

  app.use('/assets/aistudio', (_req: Request, res: Response) => {
    res.status(404).send('Not found');
  });

  app.post('/api/_gw', async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const op = typeof body.op === 'string' ? body.op.trim() : '';
    const target = Object.prototype.hasOwnProperty.call(GATEWAY_OPS, op) ? GATEWAY_OPS[op] : undefined;

    if (!target) {
      res.status(400).json({ success: false, message: 'Invalid operation' });
      return;
    }

    let upstreamUrl = `${UPSTREAM_ORIGIN}${target.path}`;
    if (target.method === 'GET' && body.query && typeof body.query === 'object') {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(body.query as Record<string, unknown>)) {
        if (v !== undefined && v !== null) {
          qs.set(k, String(v));
        }
      }
      const encoded = qs.toString();
      if (encoded) upstreamUrl += `?${encoded}`;
    }

    const forwardHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const authHeader = req.header('authorization');
    if (authHeader) forwardHeaders['Authorization'] = authHeader;
    const devHeader = req.header('x-device-id');
    if (devHeader) forwardHeaders['X-Device-Id'] = devHeader;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);

    try {
      const upstreamRes = await fetch(upstreamUrl, {
        method: target.method,
        headers: forwardHeaders,
        body: target.method === 'POST' ? JSON.stringify(body.payload ?? {}) : undefined,
        signal: controller.signal,
      });

      const text = await upstreamRes.text();
      let parsed: unknown = {};
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch {
        parsed = { success: false, message: 'Server response format error' };
      }
      res.status(upstreamRes.status).json(parsed);
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      res.status(502).json({
        success: false,
        message: isAbort
          ? 'Server မှ အချိန်ကြာသည်အထိ အကြောင်းပြန်မှု မရပါ (Timeout)'
          : 'Server သို့ ချိတ်ဆက်၍ မရပါ',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  app.get('/api/_asset/*', async (req: Request, res: Response) => {
    const rawParam = String((req.params as Record<string, string>)[0] || '').trim();
    if (
      !rawParam ||
      rawParam.includes('..') ||
      rawParam.includes('\\') ||
      rawParam.startsWith('/') ||
      !/^[a-zA-Z0-9._/-]+$/.test(rawParam)
    ) {
      res.status(400).end();
      return;
    }

    const encodedPath = rawParam
      .split('/')
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join('/');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);

    try {
      const upstreamRes = await fetch(`${UPSTREAM_ORIGIN}/api/product-image/${encodedPath}`, {
        signal: controller.signal,
      });
      if (!upstreamRes.ok) {
        res.status(upstreamRes.status).end();
        return;
      }
      const contentType = upstreamRes.headers.get('content-type') || 'application/octet-stream';
      if (!contentType.startsWith('image/')) {
        res.status(415).end();
        return;
      }
      const arrBuf = await upstreamRes.arrayBuffer();
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(Buffer.from(arrBuf));
    } catch {
      res.status(502).end();
    } finally {
      clearTimeout(timer);
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
