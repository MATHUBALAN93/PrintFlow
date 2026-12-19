import bcrypt from 'bcrypt';
import { env } from '../config/env';
import * as adminRepository from '../repositories/admin.repository';
import {
  generateOpaqueToken,
  parseDurationToMs,
  sha256Hex,
  signAdminSessionToken,
} from '../utils/crypto';
import { AppError, createUnauthorizedError } from '../utils/errors';

export async function loginAdmin(params: {
  email: string;
  password: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const shop = await adminRepository.findShopBySlugBasic(env.SHOP_SLUG);
  if (!shop) {
    throw new AppError(
      503,
      'SHOP_NOT_CONFIGURED',
      'Shop has not been initialized. Run database seed first.'
    );
  }

  const admin = await adminRepository.findAdminByShopAndEmail(shop.id, params.email);
  if (!admin || !admin.isActive) {
    throw createUnauthorizedError('Invalid email or password.');
  }

  const passwordValid = await bcrypt.compare(params.password, admin.passwordHash);
  if (!passwordValid) {
    throw createUnauthorizedError('Invalid email or password.');
  }

  const jti = generateOpaqueToken(16);
  const rawToken = signAdminSessionToken({
    sub: admin.id,
    shopId: admin.shopId,
    role: admin.role,
    jti,
  });

  const maxAgeMs = parseDurationToMs(env.JWT_EXPIRES_IN);
  const expiresAt = new Date(Date.now() + maxAgeMs);

  await adminRepository.createAdminSession({
    adminUserId: admin.id,
    tokenHash: sha256Hex(rawToken),
    expiresAt,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  await adminRepository.updateAdminLastLogin(admin.id);

  return {
    token: rawToken,
    maxAgeMs,
    admin: {
      id: admin.id,
      shopId: admin.shopId,
      name: admin.name,
      email: admin.email,
      role: admin.role,
      shop: admin.shop,
    },
  };
}

export async function logoutAdmin(sessionId: string) {
  await adminRepository.revokeSessionById(sessionId);
}

export async function getAuthenticatedProfile(adminUserId: string) {
  const profile = await adminRepository.getAdminProfileById(adminUserId);
  if (!profile || !profile.isActive) {
    throw createUnauthorizedError('Admin account is inactive or unavailable.');
  }
  return profile;
}
