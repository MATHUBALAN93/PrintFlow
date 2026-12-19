import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { AdminRole } from '@prisma/client';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import * as adminRepository from '../src/repositories/admin.repository';
import * as pricingRepository from '../src/repositories/pricing.repository';

vi.mock('../src/repositories/admin.repository');
vi.mock('../src/repositories/pricing.repository');

describe('Admin Auth & Pricing RBAC', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('blocks unauthenticated access to /api/v1/admin/auth/me and /api/v1/admin/pricing', async () => {
    const meRes = await request(app).get('/api/v1/admin/auth/me');
    expect(meRes.status).toBe(401);
    expect(meRes.body.error.code).toBe('UNAUTHORIZED');

    const pricingRes = await request(app).get('/api/v1/admin/pricing');
    expect(pricingRes.status).toBe(401);
  });

  it('allows OWNER login via HttpOnly cookie, fetches profile, updates pricing, and revokes on logout', async () => {
    const passwordHash = await bcrypt.hash('StrongPass!123', 4);
    const shopId = '11111111-1111-1111-1111-111111111111';
    const ownerId = '22222222-2222-2222-2222-222222222222';
    const sessionId = '33333333-3333-3333-3333-333333333333';

    vi.mocked(adminRepository.findShopBySlugBasic).mockResolvedValue({
      id: shopId,
      slug: 'main-shop',
      name: 'PrintFlow Shop',
    });
    vi.mocked(adminRepository.findAdminByShopAndEmail).mockResolvedValue({
      id: ownerId,
      shopId,
      name: 'Owner',
      email: 'owner@example.com',
      passwordHash,
      role: AdminRole.OWNER,
      isActive: true,
      lastLoginAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      shop: { id: shopId, slug: 'main-shop', name: 'PrintFlow Shop' },
    });
    vi.mocked(adminRepository.createAdminSession).mockResolvedValue({
      id: sessionId,
      adminUserId: ownerId,
      tokenHash: 'hash',
      expiresAt: new Date(Date.now() + 86400_000),
      ipAddress: '127.0.0.1',
      userAgent: 'vitest',
      revokedAt: null,
      createdAt: new Date(),
    });
    vi.mocked(adminRepository.updateAdminLastLogin).mockResolvedValue({} as never);

    const loginRes = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ email: 'owner@example.com', password: 'StrongPass!123' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.admin.role).toBe('OWNER');

    const cookies = loginRes.headers['set-cookie'];
    expect(cookies).toBeDefined();
    const sessionCookie = Array.isArray(cookies) ? cookies[0] : cookies;
    expect(sessionCookie).toContain(`${env.COOKIE_NAME}=`);
    expect(sessionCookie).toContain('HttpOnly');

    vi.mocked(adminRepository.findActiveSessionByTokenHash).mockResolvedValue({
      id: sessionId,
      adminUserId: ownerId,
      tokenHash: 'hash',
      expiresAt: new Date(Date.now() + 86400_000),
      ipAddress: '127.0.0.1',
      userAgent: 'vitest',
      revokedAt: null,
      createdAt: new Date(),
      adminUser: {
        id: ownerId,
        shopId,
        name: 'Owner',
        email: 'owner@example.com',
        passwordHash,
        role: AdminRole.OWNER,
        isActive: true,
        lastLoginAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
        shop: { id: shopId, slug: 'main-shop', name: 'PrintFlow Shop' },
      },
    });
    vi.mocked(adminRepository.getAdminProfileById).mockResolvedValue({
      id: ownerId,
      shopId,
      name: 'Owner',
      email: 'owner@example.com',
      role: AdminRole.OWNER,
      isActive: true,
      lastLoginAt: new Date(),
      shop: { id: shopId, slug: 'main-shop', name: 'PrintFlow Shop' },
    });

    const meRes = await request(app)
      .get('/api/v1/admin/auth/me')
      .set('Cookie', sessionCookie);

    expect(meRes.status).toBe(200);
    expect(meRes.body.data.admin.email).toBe('owner@example.com');

    vi.mocked(pricingRepository.replacePricingRules).mockResolvedValue([]);

    const updateRes = await request(app)
      .put('/api/v1/admin/pricing/rules')
      .set('Cookie', sessionCookie)
      .send({
        rules: [
          {
            paperSizeCode: 'a4',
            paperSizeLabel: 'A4',
            printType: 'BLACK_AND_WHITE',
            printSide: 'SINGLE_SIDED',
            pricePerPagePaise: 200,
            minPages: 1,
            maxPages: null,
            isActive: true,
          },
        ],
      });

    expect(updateRes.status).toBe(200);
    expect(pricingRepository.replacePricingRules).toHaveBeenCalledTimes(1);

    vi.mocked(adminRepository.revokeSessionById).mockResolvedValue({} as never);
    const logoutRes = await request(app)
      .post('/api/v1/admin/auth/logout')
      .set('Cookie', sessionCookie);
    expect(logoutRes.status).toBe(200);
    expect(adminRepository.revokeSessionById).toHaveBeenCalledWith(sessionId);
  });

  it('forbids STAFF from modifying pricing rules (403 FORBIDDEN)', async () => {
    const passwordHash = await bcrypt.hash('StaffPass!123', 4);
    const shopId = '11111111-1111-1111-1111-111111111111';
    const staffId = '44444444-4444-4444-4444-444444444444';
    const sessionId = '55555555-5555-5555-5555-555555555555';

    vi.mocked(adminRepository.findShopBySlugBasic).mockResolvedValue({
      id: shopId,
      slug: 'main-shop',
      name: 'PrintFlow Shop',
    });
    vi.mocked(adminRepository.findAdminByShopAndEmail).mockResolvedValue({
      id: staffId,
      shopId,
      name: 'Staff',
      email: 'staff@example.com',
      passwordHash,
      role: AdminRole.STAFF,
      isActive: true,
      lastLoginAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      shop: { id: shopId, slug: 'main-shop', name: 'PrintFlow Shop' },
    });
    vi.mocked(adminRepository.createAdminSession).mockResolvedValue({} as never);
    vi.mocked(adminRepository.updateAdminLastLogin).mockResolvedValue({} as never);

    const loginRes = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ email: 'staff@example.com', password: 'StaffPass!123' });

    const sessionCookie = (loginRes.headers['set-cookie'] as string[])[0];

    vi.mocked(adminRepository.findActiveSessionByTokenHash).mockResolvedValue({
      id: sessionId,
      adminUserId: staffId,
      tokenHash: 'hash',
      expiresAt: new Date(Date.now() + 86400_000),
      ipAddress: '127.0.0.1',
      userAgent: 'vitest',
      revokedAt: null,
      createdAt: new Date(),
      adminUser: {
        id: staffId,
        shopId,
        name: 'Staff',
        email: 'staff@example.com',
        passwordHash,
        role: AdminRole.STAFF,
        isActive: true,
        lastLoginAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
        shop: { id: shopId, slug: 'main-shop', name: 'PrintFlow Shop' },
      },
    });

    const res = await request(app)
      .put('/api/v1/admin/pricing/rules')
      .set('Cookie', sessionCookie)
      .send({
        rules: [
          {
            paperSizeCode: 'A4',
            paperSizeLabel: 'A4',
            printType: 'BLACK_AND_WHITE',
            printSide: 'SINGLE_SIDED',
            pricePerPagePaise: 200,
            minPages: 1,
            maxPages: null,
            isActive: true,
          },
        ],
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
