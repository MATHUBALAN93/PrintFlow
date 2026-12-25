import type { NextFunction, Request, Response } from 'express';
import * as notificationService from '../services/notification.service';

export async function retryNotification(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await notificationService.retryFailedNotification(
      req.admin!.shopId,
      String(req.params.id),
      req.admin!.adminUserId,
      req.ip
    );
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}
