import { z } from 'zod';
import { OrderStatus, PaymentStatus } from '@prisma/client';

export const excelReportQuerySchema = z.object({
  fromDate: z.string().trim().optional(),
  toDate: z.string().trim().optional(),
  orderStatus: z.nativeEnum(OrderStatus).optional(),
  paymentStatus: z.nativeEnum(PaymentStatus).optional(),
});

export type ExcelReportQuery = z.infer<typeof excelReportQuerySchema>;
