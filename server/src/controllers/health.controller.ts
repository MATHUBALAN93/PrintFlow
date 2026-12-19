import type { Request, Response } from 'express';
import { env } from '../config/env';
import { checkDatabaseHealth } from '../repositories/shop.repository';

export async function getHealth(_req: Request, res: Response) {
  let database: 'connected' | 'not_configured' | 'unreachable' = 'not_configured';

  if (env.DATABASE_URL) {
    try {
      await checkDatabaseHealth();
      database = 'connected';
    } catch {
      database = 'unreachable';
    }
  }

  const isHealthy = database === 'connected' || database === 'not_configured';
  res.status(isHealthy ? 200 : 503).json({
    success: isHealthy,
    data: {
      service: 'printflow-server',
      status: isHealthy ? 'ok' : 'degraded',
      database,
      timestamp: new Date().toISOString(),
    },
  });
}
