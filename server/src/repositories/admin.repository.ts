import { prisma } from '../config/prisma';

export async function findShopBySlugBasic(slug: string) {
  return prisma.shop.findUnique({
    where: { slug },
    select: { id: true, slug: true, name: true },
  });
}

export async function findAdminByShopAndEmail(shopId: string, email: string) {
  return prisma.adminUser.findUnique({
    where: {
      shopId_email: {
        shopId,
        email: email.toLowerCase(),
      },
    },
    include: {
      shop: {
        select: {
          id: true,
          slug: true,
          name: true,
        },
      },
    },
  });
}

export async function createAdminSession(params: {
  adminUserId: string;
  tokenHash: string;
  expiresAt: Date;
  ipAddress?: string;
  userAgent?: string;
}) {
  return prisma.adminSession.create({
    data: {
      adminUserId: params.adminUserId,
      tokenHash: params.tokenHash,
      expiresAt: params.expiresAt,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    },
  });
}

export async function findActiveSessionByTokenHash(tokenHash: string) {
  return prisma.adminSession.findUnique({
    where: { tokenHash },
    include: {
      adminUser: {
        include: {
          shop: {
            select: {
              id: true,
              slug: true,
              name: true,
            },
          },
        },
      },
    },
  });
}

export async function revokeSessionById(sessionId: string) {
  return prisma.adminSession.update({
    where: { id: sessionId },
    data: { revokedAt: new Date() },
  });
}

export async function updateAdminLastLogin(adminUserId: string) {
  return prisma.adminUser.update({
    where: { id: adminUserId },
    data: { lastLoginAt: new Date() },
  });
}

export async function getAdminProfileById(adminUserId: string) {
  return prisma.adminUser.findUnique({
    where: { id: adminUserId },
    select: {
      id: true,
      shopId: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      lastLoginAt: true,
      shop: {
        select: {
          id: true,
          slug: true,
          name: true,
        },
      },
    },
  });
}
