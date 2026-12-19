import type { NextFunction, Request, Response } from 'express';
import { AdminRole } from '@prisma/client';
import { env } from '../config/env';
import { sha256Hex, verifyAdminSessionToken } from '../utils/crypto';
import { createForbiddenError, createUnauthorizedError } from '../utils/errors';
import * as adminRepository from '../repositories/admin.repository';

function extractSessionToken(req: Request): string | null {
  const cookieToken = req.cookies?.[env.COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim().length > 0) {
    return cookieToken.trim();
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer.length > 0) {
      return bearer;
    }
  }

  return null;
}

export async function authenticateAdmin(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = extractSessionToken(req);
    if (!token) {
      throw createUnauthorizedError('Admin authentication required.');
    }

    let payload;
    try {
      payload = verifyAdminSessionToken(token);
    } catch {
      throw createUnauthorizedError('Invalid or expired admin session.');
    }

    const tokenHash = sha256Hex(token);
    const session = await adminRepository.findActiveSessionByTokenHash(tokenHash);

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt <= new Date() ||
      !session.adminUser.isActive ||
      session.adminUser.id !== payload.sub ||
      session.adminUser.shopId !== payload.shopId
    ) {
      throw createUnauthorizedError('Session is invalid or has been revoked.');
    }

    req.admin = {
      adminUserId: session.adminUser.id,
      sessionId: session.id,
      shopId: session.adminUser.shopId,
      email: session.adminUser.email,
      name: session.adminUser.name,
      role: session.adminUser.role,
    };

    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...allowedRoles: AdminRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.admin) {
      next(createUnauthorizedError('Admin authentication required.'));
      return;
    }
    if (!allowedRoles.includes(req.admin.role)) {
      next(createForbiddenError('You do not have permission to perform this action.'));
      return;
    }
    next();
  };
}
