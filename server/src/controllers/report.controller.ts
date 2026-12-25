import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import * as reportService from '../services/report.service';
import * as retentionService from '../services/retention.service';
import { createUnauthorizedError } from '../utils/errors';
import type { ExcelReportQuery } from '../schemas/report.schema';

export async function exportOrdersExcel(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await reportService.generateOrdersExcelReport(
      req.admin!.shopId,
      req.query as unknown as ExcelReportQuery
    );

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.fileName}"`
    );
    res.status(200).send(result.buffer);
  } catch (error) {
    next(error);
  }
}

export async function runAdminRetentionCleanup(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const summary = await retentionService.runDocumentRetentionForShop(req.admin!.shopId);
    res.status(200).json({ success: true, data: { summary } });
  } catch (error) {
    next(error);
  }
}

export async function runCronRetentionCleanup(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const provided = req.get('x-cron-secret') ?? '';
    const expected = env.CRON_SECRET ?? '';

    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length === 0 || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw createUnauthorizedError('Invalid cron secret.');
    }

    const results = await retentionService.runDocumentRetentionAllShops();
    res.status(200).json({ success: true, data: { results } });
  } catch (error) {
    next(error);
  }
}
