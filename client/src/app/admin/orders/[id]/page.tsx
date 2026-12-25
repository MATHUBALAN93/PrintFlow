'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Download,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Calculator,
  Send,
  ShieldAlert,
  Lock,
  Mail,
  RotateCw,
} from 'lucide-react';
import { AdminShell, type AdminProfile } from '@/components/admin/AdminShell';
import { apiRequest, ApiClientError } from '@/lib/api-client';
import { formatDateTime, formatPaiseToInr } from '@/lib/formatters';
import { OrderStatusBadge, PaymentStatusBadge } from '@/components/customer/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { OrderStatus, PaymentStatus } from '@/types/printflow';

interface OrderDetailData {
  id: string;
  orderNumber: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  totalEstimatedPages: number;
  customerNotes: string | null;
  adminNotes: string | null;
  cancellationReason: string | null;
  unpaidPrintOverride: boolean;
  unpaidOverrideReason: string | null;
  createdAt: string;
  completedAt: string | null;
  customer: {
    fullName: string;
    email: string;
    phone: string;
  };
  shop: {
    defaultQuoteValidityHours: number;
  };
  documents: Array<{
    id: string;
    originalFileName: string;
    actualPageCount: number;
    selectedPageCount: number;
    pageSelectionType: 'ALL' | 'CUSTOM';
    pageRanges: string | null;
    printSide: string;
    printType: string;
    colourPageRanges: string | null;
    paperSizeCode: string;
    bindingCode: string;
    copies: number;
    documentNotes: string | null;
    status: string;
    retainIndefinitely: boolean;
  }>;
  quotations: Array<{
    id: string;
    version: number;
    status: string;
    subtotalPaise: number;
    discountPaise: number;
    bindingTotalPaise: number;
    extraChargesPaise: number;
    totalAmountPaise: number;
    adminAdjustmentNote: string | null;
    validUntil: string;
    sentAt: string | null;
    createdAt: string;
    createdByAdmin: { name: string; email: string };
    lineItems: Array<{
      id: string;
      description: string;
      pageCount: number;
      copies: number;
      unitPricePaise: number;
      bindingFeePaise: number;
      lineTotalPaise: number;
    }>;
  }>;
  statusHistory: Array<{
    id: string;
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    changedByType: string;
    reason: string | null;
    createdAt: string;
    changedByAdmin: { name: string; role: string } | null;
  }>;
  notificationLogs: Array<{
    id: string;
    templateKey: string;
    recipientEmail: string;
    subject: string;
    status: 'PENDING' | 'SENT' | 'FAILED';
    errorMessage: string | null;
    retryCount: number;
    sentAt: string | null;
    createdAt: string;
  }>;
}

interface QuoteLineItemDraft {
  orderDocumentId: string | null;
  description: string;
  pageCount: number;
  copies: number;
  unitPriceRupees: string;
  bindingFeeRupees: string;
}

interface SuggestedPricingApi {
  isComplete: boolean;
  missingRules: string[];
  suggestedDiscountPaise: number;
  matchedDiscountSlab: {
    name: string;
    discountPercent: number;
    requiresAdminApproval: boolean;
  } | null;
  lineItems: Array<{
    orderDocumentId: string;
    description: string;
    pageCount: number;
    copies: number;
    unitPricePaise: number;
    bindingFeePaise: number;
  }>;
}

function OrderDetailContent({ admin }: { admin: AdminProfile }) {
  const params = useParams<{ id: string }>();
  const orderId = params?.id ?? '';

  const [order, setOrder] = useState<OrderDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [adminNotes, setAdminNotes] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelForm, setShowCancelForm] = useState(false);

  const [allowUnpaidOverride, setAllowUnpaidOverride] = useState(false);
  const [unpaidOverrideReason, setUnpaidOverrideReason] = useState('');

  // Quotation builder state
  const [lineItems, setLineItems] = useState<QuoteLineItemDraft[]>([]);
  const [discountRupees, setDiscountRupees] = useState('0.00');
  const [extraRupees, setExtraRupees] = useState('0.00');
  const [quoteNote, setQuoteNote] = useState('');
  const [validHours, setValidHours] = useState('72');
  const [suggestionWarnings, setSuggestionWarnings] = useState<string[]>([]);

  const loadOrder = useCallback(async () => {
    if (!orderId) return;
    try {
      const data = await apiRequest<{ order: OrderDetailData }>(`/admin/orders/${orderId}`);
      setOrder(data.order);
      setAdminNotes(data.order.adminNotes ?? '');
      setValidHours(String(data.order.shop.defaultQuoteValidityHours || 72));
      setLineItems((prev) =>
        prev.length > 0
          ? prev
          : data.order.documents.map((doc) => ({
              orderDocumentId: doc.id,
              description: `${doc.originalFileName} (${doc.paperSizeCode}, ${doc.printSide}, ${doc.printType})`,
              pageCount: doc.selectedPageCount,
              copies: doc.copies,
              unitPriceRupees: '0.00',
              bindingFeeRupees: '0.00',
            }))
      );
      setLoading(false);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to load order details.',
      });
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  const quotePreviewPaise = useMemo(() => {
    let subtotal = 0;
    let binding = 0;
    for (const item of lineItems) {
      const unit = Math.round((Number(item.unitPriceRupees) || 0) * 100);
      const bind = Math.round((Number(item.bindingFeeRupees) || 0) * 100);
      subtotal += item.pageCount * item.copies * unit;
      binding += bind;
    }
    const extra = Math.round((Number(extraRupees) || 0) * 100);
    const discount = Math.round((Number(discountRupees) || 0) * 100);
    return {
      subtotal,
      binding,
      extra,
      discount,
      total: Math.max(0, subtotal + binding + extra - discount),
    };
  }, [lineItems, extraRupees, discountRupees]);

  async function handleDownloadPdf(docId: string) {
    setBusyAction(`dl-${docId}`);
    setNotice(null);
    try {
      const res = await apiRequest<{ signedUrl: string }>(
        `/admin/orders/${orderId}/documents/${docId}/signed-url`
      );
      window.open(res.signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to generate download link.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleRetention(docId: string, retainIndefinitely: boolean) {
    setBusyAction(`ret-${docId}`);
    setNotice(null);
    try {
      await apiRequest(`/admin/orders/${orderId}/documents/${docId}/retention`, {
        method: 'PATCH',
        body: JSON.stringify({ retainIndefinitely }),
      });
      await loadOrder();
      setNotice({
        type: 'success',
        text: retainIndefinitely
          ? 'Document marked for indefinite retention.'
          : 'Document returned to standard 48-hour retention.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to update retention.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveAdminNotes() {
    setBusyAction('notes');
    setNotice(null);
    try {
      await apiRequest(`/admin/orders/${orderId}/notes`, {
        method: 'PATCH',
        body: JSON.stringify({ adminNotes: adminNotes.trim() || null }),
      });
      setNotice({ type: 'success', text: 'Internal admin notes saved.' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to save notes.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleStatusTransition(targetStatus: OrderStatus) {
    setBusyAction(`status-${targetStatus}`);
    setNotice(null);
    try {
      await apiRequest(`/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          targetStatus,
          ...(targetStatus === 'CANCELLED' ? { reason: cancelReason.trim() } : {}),
          ...(targetStatus === 'PROCESSING' && allowUnpaidOverride
            ? {
                allowUnpaidOverride: true,
                unpaidOverrideReason: unpaidOverrideReason.trim(),
              }
            : {}),
        }),
      });
      setShowCancelForm(false);
      setCancelReason('');
      await loadOrder();
      setNotice({
        type: 'success',
        text: `Order updated to ${targetStatus.replaceAll('_', ' ')}.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Status update failed.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSuggestQuotation() {
    setBusyAction('suggest');
    setNotice(null);
    setSuggestionWarnings([]);
    try {
      const res = await apiRequest<{ suggestion: SuggestedPricingApi }>(
        `/admin/orders/${orderId}/quotations/suggest`,
        { method: 'POST' }
      );
      const s = res.suggestion;
      setLineItems(
        s.lineItems.map((item) => ({
          orderDocumentId: item.orderDocumentId,
          description: item.description,
          pageCount: item.pageCount,
          copies: item.copies,
          unitPriceRupees: (item.unitPricePaise / 100).toFixed(2),
          bindingFeeRupees: (item.bindingFeePaise / 100).toFixed(2),
        }))
      );
      setDiscountRupees((s.suggestedDiscountPaise / 100).toFixed(2));
      setSuggestionWarnings(s.missingRules);
      if (s.matchedDiscountSlab) {
        setQuoteNote(
          `Applied ${s.matchedDiscountSlab.name} (${s.matchedDiscountSlab.discountPercent}% discount).`
        );
      }
      setNotice({
        type: s.isComplete ? 'success' : 'error',
        text: s.isComplete
          ? 'Suggested quotation calculated from active pricing rules.'
          : 'Some pricing rules are missing. Review warnings and enter rates manually.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to suggest quotation.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendQuotation() {
    setBusyAction('send-quote');
    setNotice(null);
    try {
      await apiRequest(`/admin/orders/${orderId}/quotations`, {
        method: 'POST',
        body: JSON.stringify({
          lineItems: lineItems.map((item) => ({
            orderDocumentId: item.orderDocumentId,
            description: item.description,
            pageCount: item.pageCount,
            copies: item.copies,
            unitPricePaise: Math.round((Number(item.unitPriceRupees) || 0) * 100),
            bindingFeePaise: Math.round((Number(item.bindingFeeRupees) || 0) * 100),
          })),
          discountPaise: quotePreviewPaise.discount,
          extraChargesPaise: quotePreviewPaise.extra,
          adminAdjustmentNote: quoteNote.trim() || null,
          validHours: Number(validHours) || 72,
          sendImmediately: true,
        }),
      });
      await loadOrder();
      setNotice({
        type: 'success',
        text: 'New quotation version issued and order marked QUOTATION SENT.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to issue quotation.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRetryEmail(notificationId: string) {
    setBusyAction(`retry-${notificationId}`);
    setNotice(null);
    try {
      const res = await apiRequest<{ status: string; errorMessage?: string }>(
        `/admin/notifications/${notificationId}/retry`,
        { method: 'POST' }
      );
      await loadOrder();
      setNotice({
        type: res.status === 'SENT' ? 'success' : 'error',
        text:
          res.status === 'SENT'
            ? 'Email notification re-sent successfully.'
            : res.errorMessage || 'Retry failed.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to retry email.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-12">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        Loading order details...
      </div>
    );
  }

  if (!order) {
    return (
      <div className="space-y-4">
        <Link
          href="/admin/orders"
          className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Orders
        </Link>
        <p className="text-sm text-destructive">{notice?.text ?? 'Order not found.'}</p>
      </div>
    );
  }

  const canQuote =
    order.orderStatus !== 'CANCELLED' &&
    order.orderStatus !== 'COMPLETED' &&
    order.paymentStatus !== 'PAID';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <Link
            href="/admin/orders"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground mb-2"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Orders
          </Link>
          <h1 className="text-2xl font-bold tracking-tight">{order.orderNumber}</h1>
          <p className="text-xs text-muted-foreground mt-1">
            Created {formatDateTime(order.createdAt)} • {order.documents.length} PDF(s) •{' '}
            {order.totalEstimatedPages} total printable pages
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <OrderStatusBadge status={order.orderStatus} />
          <PaymentStatusBadge status={order.paymentStatus} />
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${
            notice.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Top Grid: Customer + Status Controls */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Customer &amp; Internal Notes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <div className="font-semibold">{order.customer.fullName}</div>
              <div className="text-muted-foreground">{order.customer.email}</div>
              <div className="text-muted-foreground">{order.customer.phone}</div>
            </div>
            {order.customerNotes && (
              <div className="rounded-md bg-muted/40 p-2.5 text-xs">
                <strong>Customer Note:</strong> {order.customerNotes}
              </div>
            )}
            <div className="space-y-1.5 pt-2 border-t">
              <Label>Internal Admin Notes (Private)</Label>
              <Input
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="Notes visible only to shop staff"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyAction === 'notes'}
                onClick={handleSaveAdminNotes}
              >
                Save Notes
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Status Actions */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Order Workflow Actions</CardTitle>
            <CardDescription>
              Advance printing stages safely. Unpaid orders are blocked from entering
              PROCESSING unless an explicit Owner override is recorded.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {order.orderStatus === 'NEW' && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction !== null}
                  onClick={() => handleStatusTransition('UNDER_REVIEW')}
                >
                  Mark Under Review
                </Button>
              )}

              {(order.orderStatus === 'CONFIRMED' ||
                order.orderStatus === 'QUOTATION_SENT') && (
                <Button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => handleStatusTransition('PROCESSING')}
                >
                  Start Printing (Processing)
                </Button>
              )}

              {order.orderStatus === 'PROCESSING' && (
                <Button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => handleStatusTransition('READY_FOR_PICKUP')}
                >
                  Mark Ready for Pickup
                </Button>
              )}

              {order.orderStatus === 'READY_FOR_PICKUP' && (
                <Button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => handleStatusTransition('COMPLETED')}
                >
                  Mark Completed (Collected)
                </Button>
              )}

              {order.orderStatus !== 'COMPLETED' && order.orderStatus !== 'CANCELLED' && (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => setShowCancelForm((v) => !v)}
                >
                  Cancel Order
                </Button>
              )}
            </div>

            {order.paymentStatus !== 'PAID' &&
              !order.unpaidPrintOverride &&
              (order.orderStatus === 'QUOTATION_SENT' ||
                order.orderStatus === 'CONFIRMED') && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs space-y-2">
                  <div className="flex items-center gap-1.5 font-medium text-amber-900">
                    <ShieldAlert className="h-4 w-4" />
                    Payment not yet received ({order.paymentStatus})
                  </div>
                  {admin.role === 'OWNER' ? (
                    <>
                      <label className="flex items-center gap-2 text-amber-900">
                        <input
                          type="checkbox"
                          checked={allowUnpaidOverride}
                          onChange={(e) => setAllowUnpaidOverride(e.target.checked)}
                        />
                        Authorize printing without online payment (audited Owner exception)
                      </label>
                      {allowUnpaidOverride && (
                        <Input
                          placeholder="Reason for unpaid print exception (e.g. Pay cash at pickup)"
                          value={unpaidOverrideReason}
                          onChange={(e) => setUnpaidOverrideReason(e.target.value)}
                          className="bg-white"
                        />
                      )}
                    </>
                  ) : (
                    <p className="text-amber-800">
                      Only a shop OWNER can authorize printing before payment is verified.
                    </p>
                  )}
                </div>
              )}

            {showCancelForm && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2">
                <Label className="text-red-900">Cancellation Reason (Required)</Label>
                <Input
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Explain why this order is being cancelled"
                  className="bg-white"
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={!cancelReason.trim() || busyAction !== null}
                    onClick={() => handleStatusTransition('CANCELLED')}
                  >
                    Confirm Cancellation
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowCancelForm(false)}
                  >
                    Close
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Documents */}
      <Card>
        <CardHeader>
          <CardTitle>Uploaded PDF Documents</CardTitle>
          <CardDescription>
            Download documents via short-lived private signed URLs (every download is audited).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {order.documents.map((doc) => (
            <div
              key={doc.id}
              className="rounded-lg border p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
            >
              <div className="space-y-1 text-sm">
                <div className="flex items-center gap-2 font-medium">
                  <span>{doc.originalFileName}</span>
                  {doc.retainIndefinitely && <Badge variant="warning">Retained Hold</Badge>}
                  {doc.status === 'DELETED' && <Badge variant="destructive">Erased</Badge>}
                </div>
                <div className="text-xs text-muted-foreground">
                  {doc.selectedPageCount} / {doc.actualPageCount} pages • {doc.copies} cop
                  {doc.copies === 1 ? 'y' : 'ies'} • {doc.paperSizeCode} •{' '}
                  {doc.printSide} • {doc.printType} • Binding: {doc.bindingCode}
                  {doc.pageSelectionType === 'CUSTOM' && doc.pageRanges
                    ? ` • Ranges: ${doc.pageRanges}`
                    : ''}
                  {doc.colourPageRanges ? ` • Colour pages: ${doc.colourPageRanges}` : ''}
                </div>
                {doc.documentNotes && (
                  <div className="text-xs italic text-muted-foreground">
                    Note: {doc.documentNotes}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={doc.status === 'DELETED' || busyAction === `ret-${doc.id}`}
                  onClick={() =>
                    handleToggleRetention(doc.id, !doc.retainIndefinitely)
                  }
                >
                  <Lock className="h-3.5 w-3.5" />
                  {doc.retainIndefinitely ? 'Release Hold' : 'Retain File'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={doc.status === 'DELETED' || busyAction === `dl-${doc.id}`}
                  onClick={() => handleDownloadPdf(doc.id)}
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PDF
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Quotation Builder */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle>Quotation Builder</CardTitle>
            <CardDescription>
              Issuing a new quotation creates an immutable version and preserves prior
              history.
            </CardDescription>
          </div>
          {canQuote && (
            <Button
              type="button"
              variant="outline"
              disabled={busyAction === 'suggest'}
              onClick={handleSuggestQuotation}
            >
              {busyAction === 'suggest' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Calculator className="h-4 w-4" />
              )}
              Calculate Suggested Quote
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {suggestionWarnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
              <div className="font-semibold">Missing / Manual Review Items:</div>
              <ul className="list-disc pl-4 space-y-0.5">
                {suggestionWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {canQuote ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 pr-3">Description</th>
                      <th className="py-2 pr-3">Pages × Copies</th>
                      <th className="py-2 pr-3">Rate / Page (₹)</th>
                      <th className="py-2 pr-3">Binding Fee (₹)</th>
                      <th className="py-2 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {lineItems.map((item, idx) => {
                      const linePaise =
                        item.pageCount *
                          item.copies *
                          Math.round((Number(item.unitPriceRupees) || 0) * 100) +
                        Math.round((Number(item.bindingFeeRupees) || 0) * 100);
                      return (
                        <tr key={idx}>
                          <td className="py-2 pr-2">
                            <Input
                              value={item.description}
                              onChange={(e) =>
                                setLineItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, description: e.target.value } : row
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="py-2 pr-2 whitespace-nowrap text-muted-foreground">
                            {item.pageCount} × {item.copies}
                          </td>
                          <td className="py-2 pr-2">
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              value={item.unitPriceRupees}
                              onChange={(e) =>
                                setLineItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, unitPriceRupees: e.target.value }
                                      : row
                                  )
                                )
                              }
                              className="w-28"
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              value={item.bindingFeeRupees}
                              onChange={(e) =>
                                setLineItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, bindingFeeRupees: e.target.value }
                                      : row
                                  )
                                )
                              }
                              className="w-28"
                            />
                          </td>
                          <td className="py-2 text-right font-medium tabular-nums">
                            {formatPaiseToInr(linePaise)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid gap-4 sm:grid-cols-4 pt-2">
                <div className="space-y-1.5">
                  <Label>Extra Charges (₹)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={extraRupees}
                    onChange={(e) => setExtraRupees(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Approved Discount (₹)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={discountRupees}
                    onChange={(e) => setDiscountRupees(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Validity (Hours)</Label>
                  <Input
                    type="number"
                    min="1"
                    max="720"
                    value={validHours}
                    onChange={(e) => setValidHours(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Customer Note (Optional)</Label>
                  <Input
                    placeholder="e.g. Bulk discount applied"
                    value={quoteNote}
                    onChange={(e) => setQuoteNote(e.target.value)}
                  />
                </div>
              </div>

              <div className="rounded-lg border bg-muted/40 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="text-sm space-y-0.5">
                  <div>
                    Subtotal: {formatPaiseToInr(quotePreviewPaise.subtotal)} • Binding:{' '}
                    {formatPaiseToInr(quotePreviewPaise.binding)} • Extra:{' '}
                    {formatPaiseToInr(quotePreviewPaise.extra)} • Discount: -
                    {formatPaiseToInr(quotePreviewPaise.discount)}
                  </div>
                  <div className="text-lg font-bold text-foreground">
                    Final Quotation Total: {formatPaiseToInr(quotePreviewPaise.total)}
                  </div>
                </div>
                <Button
                  type="button"
                  disabled={busyAction === 'send-quote' || quotePreviewPaise.total <= 0}
                  onClick={handleSendQuotation}
                >
                  {busyAction === 'send-quote' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  Send Quotation to Customer
                </Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Quotation editing is locked for {order.orderStatus} / {order.paymentStatus}{' '}
              orders.
            </p>
          )}

          {/* Quotation Version History */}
          {order.quotations.length > 0 && (
            <div className="pt-4 border-t space-y-3">
              <div className="text-sm font-semibold">Quotation Revision History</div>
              {order.quotations.map((q) => (
                <div
                  key={q.id}
                  className="rounded-lg border p-3 text-sm flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-semibold">Version {q.version}</span>{' '}
                    <Badge variant={q.status === 'SENT' ? 'default' : 'secondary'}>
                      {q.status}
                    </Badge>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      Created by {q.createdByAdmin.name} • {formatDateTime(q.createdAt)} •
                      Valid until {formatDateTime(q.validUntil)}
                    </div>
                  </div>
                  <div className="font-semibold tabular-nums">
                    {formatPaiseToInr(q.totalAmountPaise)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Status History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Order Status History</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-2 text-sm">
            {order.statusHistory.map((h) => (
              <li key={h.id} className="flex flex-wrap justify-between gap-2 border-b pb-2">
                <div>
                  <span className="font-medium">
                    {h.fromStatus ? `${h.fromStatus} → ` : ''}
                    {h.toStatus}
                  </span>
                  {h.reason && (
                    <span className="text-muted-foreground"> — {h.reason}</span>
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  {h.changedByAdmin ? `${h.changedByAdmin.name} (${h.changedByAdmin.role})` : h.changedByType}{' '}
                  • {formatDateTime(h.createdAt)}
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      {/* Email Notification Logs */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Mail className="h-4 w-4 text-primary" />
            Email Notification Logs ({order.notificationLogs.length})
          </CardTitle>
          <CardDescription>
            Transactional emails sent via Resend. Failed deliveries can be retried safely
            without affecting payment or order status.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {order.notificationLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No notifications logged yet.</p>
          ) : (
            <div className="space-y-2.5 text-sm">
              {order.notificationLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-lg border p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{log.templateKey}</span>
                      <Badge
                        variant={
                          log.status === 'SENT'
                            ? 'success'
                            : log.status === 'FAILED'
                            ? 'destructive'
                            : 'secondary'
                        }
                      >
                        {log.status}
                      </Badge>
                      {log.retryCount > 0 && (
                        <span className="text-xs text-muted-foreground">
                          Retries: {log.retryCount}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      To: {log.recipientEmail} • {log.subject} •{' '}
                      {formatDateTime(log.sentAt || log.createdAt)}
                    </div>
                    {log.errorMessage && (
                      <div className="text-xs text-destructive">{log.errorMessage}</div>
                    )}
                  </div>
                  {log.status === 'FAILED' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busyAction === `retry-${log.id}`}
                      onClick={() => handleRetryEmail(log.id)}
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      Retry Email
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminOrderDetailPage() {
  return <AdminShell>{(admin) => <OrderDetailContent admin={admin} />}</AdminShell>;
}
