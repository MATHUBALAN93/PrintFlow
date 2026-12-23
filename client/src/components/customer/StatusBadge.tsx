import React from 'react';
import { Badge } from '@/components/ui/badge';
import type { OrderStatus, PaymentStatus } from '@/types/printflow';

const orderStatusConfig: Record<
  OrderStatus,
  { label: string; variant: 'default' | 'secondary' | 'warning' | 'success' | 'destructive' }
> = {
  NEW: { label: 'New Order', variant: 'default' },
  UNDER_REVIEW: { label: 'Under Review', variant: 'secondary' },
  QUOTATION_SENT: { label: 'Quotation Sent', variant: 'warning' },
  CONFIRMED: { label: 'Confirmed', variant: 'default' },
  PROCESSING: { label: 'Printing in Progress', variant: 'warning' },
  READY_FOR_PICKUP: { label: 'Ready for Pickup', variant: 'success' },
  COMPLETED: { label: 'Completed', variant: 'success' },
  CANCELLED: { label: 'Cancelled', variant: 'destructive' },
};

const paymentStatusConfig: Record<
  PaymentStatus,
  { label: string; variant: 'default' | 'secondary' | 'warning' | 'success' | 'destructive' }
> = {
  NOT_INITIATED: { label: 'Not Initiated', variant: 'secondary' },
  PENDING: { label: 'Payment Pending', variant: 'warning' },
  PAID: { label: 'Paid', variant: 'success' },
  FAILED: { label: 'Payment Failed', variant: 'destructive' },
  REFUND_PENDING: { label: 'Refund Pending', variant: 'warning' },
  REFUNDED: { label: 'Refunded', variant: 'secondary' },
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const cfg = orderStatusConfig[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const cfg = paymentStatusConfig[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}
