import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_BASE_URL: z.string().url().default('http://localhost:3000'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  SHOP_SLUG: z.string().min(1).default('main-shop'),

  DATABASE_URL: z.string().optional().default(''),
  DIRECT_URL: z.string().optional().default(''),

  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters')
    .default('dev-only-jwt-secret-change-in-production'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  COOKIE_NAME: z.string().default('printflow_admin_session'),
  CRON_SECRET: z.string().default('dev-only-cron-secret-change'),

  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),
  SUPABASE_STORAGE_BUCKET: z.string().default('printflow-documents'),

  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),

  RESEND_API_KEY: z.string().optional().default(''),
  EMAIL_FROM: z.string().default('PrintFlow <orders@example.com>'),
});

export function parseEnv(source: Record<string, string | undefined> = process.env) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${details.join('\n')}`);
  }
  const data = parsed.data;
  if (data.NODE_ENV === 'production') {
    if (data.JWT_SECRET.startsWith('dev-only-') || data.JWT_SECRET.length < 32) {
      throw new Error('Production requires a strong 32+ character JWT_SECRET.');
    }
    if (data.CRON_SECRET.startsWith('dev-only-') || data.CRON_SECRET.length < 16) {
      throw new Error('Production requires a strong CRON_SECRET.');
    }
    if (!data.DATABASE_URL) {
      throw new Error('Production requires DATABASE_URL.');
    }
  }
  return data;
}

export const env = parseEnv();
