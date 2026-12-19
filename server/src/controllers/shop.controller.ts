import type { NextFunction, Request, Response } from 'express';
import * as shopService from '../services/shop.service';

export async function getPublicConfig(_req: Request, res: Response, next: NextFunction) {
  try {
    const config = await shopService.getPublicShopConfig();
    res.status(200).json({
      success: true,
      data: config,
    });
  } catch (error) {
    next(error);
  }
}
