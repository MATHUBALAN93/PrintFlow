import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { z } from 'zod';
import { createApp } from '../src/app';
import { parseEnv } from '../src/config/env';
import { validate } from '../src/middleware/validate';
import { errorHandler } from '../src/middleware/errorHandler';
import * as shopRepository from '../src/repositories/shop.repository';

vi.mock('../src/repositories/shop.repository');

describe('Phase 1 Core Infrastructure', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('GET /api/v1/health responds with structured 200 status envelope when DB is reachable', async () => {
    vi.mocked(shopRepository.checkDatabaseHealth).mockResolvedValueOnce(undefined);

    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.service).toBe('printflow-server');
    expect(['connected', 'not_configured']).toContain(res.body.data.database);
  });

  it('returns 404 ROUTE_NOT_FOUND for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: 'The requested endpoint does not exist.',
      },
    });
  });

  it('validate middleware rejects malformed input with 400 VALIDATION_ERROR', async () => {
    const testApp = express();
    testApp.use(express.json());
    testApp.post(
      '/test',
      validate({
        body: z.object({ email: z.string().email() }),
      }),
      (_req, res) => res.json({ success: true })
    );
    testApp.use(errorHandler);

    const res = await request(testApp).post('/test').send({ email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('parseEnv rejects default dev secrets when NODE_ENV is production', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@host:5432/db',
        JWT_SECRET: 'dev-only-jwt-secret-change-in-production',
        CRON_SECRET: 'strong-cron-secret-1234',
      })
    ).toThrow(/JWT_SECRET/);
  });
});
