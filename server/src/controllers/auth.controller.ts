import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import * as authService from '../services/auth.service';
import type { AdminLoginInput } from '../schemas/auth.schema';

function getCookieOptions(maxAgeMs?: number) {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    ...(maxAgeMs !== undefined ? { maxAge: maxAgeMs } : {}),
  };
}

export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    const body = req.body as AdminLoginInput;
    const result = await authService.loginAdmin({
      email: body.email,
      password: body.password,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    res.cookie(env.COOKIE_NAME, result.token, getCookieOptions(result.maxAgeMs));
    res.status(200).json({
      success: true,
      data: {
        admin: result.admin,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function logout(req: Request, res: Response, next: NextFunction) {
  try {
    if (req.admin?.sessionId) {
      await authService.logoutAdmin(req.admin.sessionId);
    }
    res.clearCookie(env.COOKIE_NAME, getCookieOptions());
    res.status(200).json({
      success: true,
      data: { loggedOut: true },
    });
  } catch (error) {
    next(error);
  }
}

export async function me(req: Request, res: Response, next: NextFunction) {
  try {
    const profile = await authService.getAuthenticatedProfile(req.admin!.adminUserId);
    res.status(200).json({
      success: true,
      data: { admin: profile },
    });
  } catch (error) {
    next(error);
  }
}
