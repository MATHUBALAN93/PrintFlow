import crypto from 'crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { AdminRole } from '@prisma/client';
import { env } from '../config/env';

export interface AdminJwtPayload {
  sub: string;
  shopId: string;
  role: AdminRole;
  jti: string;
}

export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('hex');
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function signAdminSessionToken(payload: AdminJwtPayload): string {
  const options: SignOptions = {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  };
  return jwt.sign(payload, env.JWT_SECRET, options);
}

export function verifyAdminSessionToken(token: string): AdminJwtPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET);
  if (typeof decoded === 'string' || !decoded.sub || !decoded.shopId || !decoded.role) {
    throw new Error('Invalid session token payload');
  }
  return decoded as unknown as AdminJwtPayload;
}

export function parseDurationToMs(duration: string): number {
  const match = /^(\d+)([smhd])$/i.exec(duration.trim());
  if (!match) {
    return 7 * 24 * 60 * 60 * 1000;
  }
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return amount * (multipliers[unit] ?? 24 * 60 * 60 * 1000);
}
