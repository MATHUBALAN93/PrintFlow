import { AdminRole, OrderStatus, PaymentStatus } from '@prisma/client';
import { createBadRequestError, createForbiddenError } from './errors';

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.NEW]: [
    OrderStatus.UNDER_REVIEW,
    OrderStatus.QUOTATION_SENT,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.UNDER_REVIEW]: [
    OrderStatus.QUOTATION_SENT,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.QUOTATION_SENT]: [
    OrderStatus.UNDER_REVIEW,
    OrderStatus.CONFIRMED,
    OrderStatus.PROCESSING,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.CONFIRMED]: [
    OrderStatus.PROCESSING,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.PROCESSING]: [
    OrderStatus.READY_FOR_PICKUP,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.READY_FOR_PICKUP]: [
    OrderStatus.COMPLETED,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.COMPLETED]: [],
  [OrderStatus.CANCELLED]: [],
};

const PRINT_QUEUE_STATUSES = new Set<OrderStatus>([
  OrderStatus.PROCESSING,
  OrderStatus.READY_FOR_PICKUP,
  OrderStatus.COMPLETED,
]);

export function validateAdminStatusTransition(params: {
  currentOrderStatus: OrderStatus;
  currentPaymentStatus: PaymentStatus;
  targetStatus: OrderStatus;
  actorRole: AdminRole;
  allowUnpaidOverride: boolean;
  unpaidOverrideReason?: string;
  cancellationReason?: string;
  alreadyHasUnpaidOverride: boolean;
}) {
  const { currentOrderStatus, targetStatus } = params;

  if (currentOrderStatus === targetStatus) {
    throw createBadRequestError(
      `Order is already in ${targetStatus} status.`,
      undefined,
      'SAME_STATUS'
    );
  }

  const allowed = ALLOWED_TRANSITIONS[currentOrderStatus] ?? [];
  if (!allowed.includes(targetStatus)) {
    throw createBadRequestError(
      `Cannot transition order from ${currentOrderStatus} to ${targetStatus}.`,
      undefined,
      'INVALID_STATUS_TRANSITION'
    );
  }

  if (targetStatus === OrderStatus.CANCELLED) {
    if (!params.cancellationReason || params.cancellationReason.trim().length === 0) {
      throw createBadRequestError(
        'Cancellation reason is required.',
        undefined,
        'CANCELLATION_REASON_REQUIRED'
      );
    }
  }

  // Block unpaid orders from entering normal print queue without explicit OWNER override
  if (
    PRINT_QUEUE_STATUSES.has(targetStatus) &&
    params.currentPaymentStatus !== PaymentStatus.PAID &&
    !params.alreadyHasUnpaidOverride
  ) {
    if (!params.allowUnpaidOverride) {
      throw createBadRequestError(
        'Unpaid orders cannot enter the printing queue without an authorized admin override.',
        undefined,
        'UNPAID_ORDER_BLOCKED'
      );
    }

    if (params.actorRole !== AdminRole.OWNER) {
      throw createForbiddenError(
        'Only a shop OWNER can authorize printing an unpaid order.'
      );
    }

    if (!params.unpaidOverrideReason || params.unpaidOverrideReason.trim().length === 0) {
      throw createBadRequestError(
        'An explicit reason is required to override unpaid print protection.',
        undefined,
        'UNPAID_OVERRIDE_REASON_REQUIRED'
      );
    }
  }
}
