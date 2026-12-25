import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import type { ExcelReportQuery } from '../schemas/report.schema';

export async function findOrdersForExcelReport(shopId: string, query: ExcelReportQuery) {
  const where: Prisma.OrderWhereInput = { shopId };

  if (query.orderStatus) {
    where.orderStatus = query.orderStatus;
  }
  if (query.paymentStatus) {
    where.paymentStatus = query.paymentStatus;
  }
  if (query.fromDate || query.toDate) {
    where.createdAt = {};
    if (query.fromDate) {
      where.createdAt.gte = new Date(query.fromDate);
    }
    if (query.toDate) {
      const end = new Date(query.toDate);
      end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }

  return prisma.order.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: {
      customer: {
        select: { fullName: true, email: true, phone: true },
      },
      documents: {
        select: {
          originalFileName: true,
          selectedPageCount: true,
          copies: true,
        },
        orderBy: { createdAt: 'asc' },
      },
      activeQuotation: {
        select: { totalAmountPaise: true },
      },
    },
  });
}
