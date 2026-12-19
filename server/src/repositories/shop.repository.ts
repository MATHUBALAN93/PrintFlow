import { prisma } from '../config/prisma';

export async function findShopBySlug(slug: string) {
  return prisma.shop.findUnique({
    where: { slug },
    include: {
      bindingOptions: {
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
        select: {
          code: true,
          label: true,
        },
      },
      pricingRules: {
        where: { isActive: true },
        distinct: ['paperSizeCode'],
        select: {
          paperSizeCode: true,
          paperSizeLabel: true,
        },
      },
    },
  });
}

export async function checkDatabaseHealth() {
  await prisma.$queryRaw`SELECT 1`;
}
