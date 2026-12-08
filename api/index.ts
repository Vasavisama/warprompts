import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';

let appPromise: Promise<Express> | null = null;

async function getApp(): Promise<Express> {
  if (!appPromise) {
    appPromise = (async () => {
      const { createApp } = await import('../server/dist/app.js');
      const ctx = await createApp();
      return ctx.app;
    })().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const app = await getApp();
    await new Promise<void>((resolve, reject) => {
      res.once('finish', resolve);
      res.once('close', resolve);
      res.once('error', reject);
      app(req as Parameters<Express>[0], res as Parameters<Express>[1]);
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Serverless initialization failure';
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: message }));
    }
  }
}
