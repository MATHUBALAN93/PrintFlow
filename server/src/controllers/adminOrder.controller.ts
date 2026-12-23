import type { NextFunction, Request, Response } from 'express';
import * as adminOrderService from '../services/adminOrder.service';
import type {
  AdminOrdersQuery,
  CreateQuotationInput,
  UpdateOrderStatusInput,
} from '../schemas/adminOrder.schema';

export async function getDashboardSummary(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await adminOrderService.getDashboardSummary(req.admin!.shopId);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function listOrders(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await adminOrderService.listOrders(
      req.admin!.shopId,
      req.query as unknown as AdminOrdersQuery
    );
    res.status(200).json({
      success: true,
      data: { orders: result.orders },
      meta: result.meta,
    });
  } catch (error) {
    next(error);
  }
}

export async function getOrderDetail(req: Request, res: Response, next: NextFunction) {
  try {
    const order = await adminOrderService.getOrderDetail(
      req.admin!.shopId,
      String(req.params.id)
    );
    res.status(200).json({ success: true, data: { order } });
  } catch (error) {
    next(error);
  }
}

export async function updateOrderStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const order = await adminOrderService.updateOrderStatus(
      req.admin!.shopId,
      String(req.params.id),
      req.admin!,
      req.body as UpdateOrderStatusInput,
      req.ip
    );
    res.status(200).json({ success: true, data: { order } });
  } catch (error) {
    next(error);
  }
}

export async function updateAdminNotes(req: Request, res: Response, next: NextFunction) {
  try {
    const order = await adminOrderService.updateAdminNotes(
      req.admin!.shopId,
      String(req.params.id),
      req.admin!.adminUserId,
      (req.body as { adminNotes: string | null }).adminNotes,
      req.ip
    );
    res.status(200).json({ success: true, data: { order } });
  } catch (error) {
    next(error);
  }
}

export async function getDocumentSignedUrl(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await adminOrderService.getAuthorizedDocumentSignedUrl(
      req.admin!.shopId,
      String(req.params.id),
      String(req.params.docId),
      req.admin!.adminUserId,
      req.ip
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function toggleDocumentRetention(req: Request, res: Response, next: NextFunction) {
  try {
    const document = await adminOrderService.toggleDocumentRetention(
      req.admin!.shopId,
      String(req.params.id),
      String(req.params.docId),
      req.admin!.adminUserId,
      (req.body as { retainIndefinitely: boolean }).retainIndefinitely,
      req.ip
    );
    res.status(200).json({ success: true, data: { document } });
  } catch (error) {
    next(error);
  }
}

export async function suggestQuotation(req: Request, res: Response, next: NextFunction) {
  try {
    const suggestion = await adminOrderService.suggestQuotationForOrder(
      req.admin!.shopId,
      String(req.params.id)
    );
    res.status(200).json({ success: true, data: { suggestion } });
  } catch (error) {
    next(error);
  }
}

export async function createQuotation(req: Request, res: Response, next: NextFunction) {
  try {
    const quotation = await adminOrderService.createQuotationForOrder(
      req.admin!.shopId,
      String(req.params.id),
      req.admin!.adminUserId,
      req.body as CreateQuotationInput,
      req.ip
    );
    res.status(201).json({ success: true, data: { quotation } });
  } catch (error) {
    next(error);
  }
}
