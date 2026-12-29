'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Printer,
  FileText,
  Clock,
  MapPin,
  Phone,
  Mail,
  Loader2,
  AlertCircle,
  CreditCard,
  CheckCircle2,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api-client';
import { formatDateTime, formatPaiseToInr } from '@/lib/formatters';
import { OrderStatusBadge, PaymentStatusBadge } from '@/components/customer/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { TrackedOrderResponse } from '@/types/printflow';

interface RazorpayHandlerResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, handler: (resp: { error?: { description?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window !== 'undefined' && window.Razorpay) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function OrderTrackingDetailPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? '';

  const [order, setOrder] = useState<TrackedOrderResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paymentNotice, setPaymentNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [paying, setPaying] = useState(false);

  const fetchTrackedOrder = useCallback(async () => {
    if (!token) return;
    try {
      const data = await apiRequest<TrackedOrderResponse>(`/track/${token}`);
      setOrder(data);
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load order details. Please check your tracking link.'
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchTrackedOrder();
  }, [fetchTrackedOrder]);

  // Opens checkout once when the customer arrives straight from order submission
  const autoPayStarted = React.useRef(false);
  useEffect(() => {
    const wantsPay = new URLSearchParams(window.location.search).get('pay') === '1';
    if (!wantsPay || !order?.canPay || autoPayStarted.current) return;
    autoPayStarted.current = true;
    window.history.replaceState(null, '', window.location.pathname);
    handlePayNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);

  async function handlePayNow() {
    if (!order?.activeQuotation) return;
    setPaying(true);
    setPaymentNotice(null);

    try {
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error('Unable to load Razorpay Checkout. Check your internet connection.');
      }

      const gatewayOrder = await apiRequest<{
        razorpayKeyId: string;
        gatewayOrderId: string;
        amountPaise: number;
        currency: string;
        orderNumber: string;
        customer: { fullName: string; email: string; phone: string };
      }>('/payments/create-order', {
        method: 'POST',
        body: JSON.stringify({
          trackingToken: token,
          quotationId: order.activeQuotation.id,
        }),
      });

      const rzp = new window.Razorpay({
        key: gatewayOrder.razorpayKeyId,
        amount: gatewayOrder.amountPaise,
        currency: gatewayOrder.currency,
        name: order.shop.name,
        description: `Print Order ${gatewayOrder.orderNumber}`,
        order_id: gatewayOrder.gatewayOrderId,
        prefill: {
          name: gatewayOrder.customer.fullName,
          email: gatewayOrder.customer.email,
          contact: gatewayOrder.customer.phone,
        },
        theme: { color: '#2563EB' },
        handler: async (response: RazorpayHandlerResponse) => {
          try {
            await apiRequest('/payments/verify', {
              method: 'POST',
              body: JSON.stringify({
                trackingToken: token,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              }),
            });
            setPaymentNotice({
              type: 'success',
              text: 'Payment verified successfully! Your print order is now confirmed.',
            });
            await fetchTrackedOrder();
          } catch (verifyErr) {
            setPaymentNotice({
              type: 'error',
              text:
                verifyErr instanceof ApiClientError
                  ? verifyErr.message
                  : 'Payment verification failed. Contact the shop if debited.',
            });
            await fetchTrackedOrder();
          } finally {
            setPaying(false);
          }
        },
        modal: {
          ondismiss: () => {
            setPaying(false);
          },
        },
      });

      rzp.on('payment.failed', (resp) => {
        setPaymentNotice({
          type: 'error',
          text: resp.error?.description || 'Payment failed. Please try again.',
        });
        setPaying(false);
        fetchTrackedOrder();
      });

      rzp.open();
    } catch (err) {
      setPaymentNotice({
        type: 'error',
        text:
          err instanceof ApiClientError || err instanceof Error
            ? err.message
            : 'Unable to initiate online payment.',
      });
      setPaying(false);
    }
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-semibold text-foreground">
            <span className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center">
              <Printer className="h-4 w-4" />
            </span>
            <span>PrintFlow</span>
          </Link>
          <Link href="/order" className="text-sm font-medium text-primary hover:underline">
            New Print Order →
          </Link>
        </div>
      </header>

      <main className="flex-1 mx-auto max-w-5xl w-full px-4 sm:px-6 py-8">
        {loading ? (
          <div className="flex items-center justify-center py-20 gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            Loading order details...
          </div>
        ) : error || !order ? (
          <Card className="max-w-lg mx-auto">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-destructive">
                <AlertCircle className="h-5 w-5" />
                Order Not Found
              </CardTitle>
              <CardDescription>{error ?? 'Invalid tracking link.'}</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/track" className="text-sm font-medium text-primary hover:underline">
                ← Try Another Tracking Link
              </Link>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            {/* Order Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-xl border bg-card p-6 shadow-sm">
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Order ID
                </div>
                <h1 className="text-2xl font-bold tracking-tight text-foreground mt-0.5">
                  {order.orderNumber}
                </h1>
                <p className="text-xs text-muted-foreground mt-1">
                  Submitted {formatDateTime(order.createdAt)} • Estimated{' '}
                  {order.totalEstimatedPages} printable page(s)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <OrderStatusBadge status={order.orderStatus} />
                <PaymentStatusBadge status={order.paymentStatus} />
              </div>
            </div>

            {paymentNotice && (
              <div
                className={`rounded-xl border p-4 flex items-start gap-3 text-sm ${
                  paymentNotice.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                {paymentNotice.type === 'success' ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                )}
                <span>{paymentNotice.text}</span>
              </div>
            )}

            {order.orderStatus === 'READY_FOR_PICKUP' && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-emerald-900">
                    Your print order is ready!
                  </div>
                  <p className="text-sm text-emerald-800 mt-0.5">
                    You can collect your documents from our shop during business hours.
                  </p>
                </div>
              </div>
            )}

            {order.orderStatus === 'CANCELLED' && order.cancellationReason && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                <div className="font-semibold text-red-900">Order Cancelled</div>
                <p className="text-sm text-red-800 mt-0.5">
                  Reason: {order.cancellationReason}
                </p>
              </div>
            )}

            <div className="grid gap-6 lg:grid-cols-3">
              <div className="lg:col-span-2 space-y-6">
                {/* Quotation & Payment Card */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-primary" />
                      Quotation &amp; Payment
                    </CardTitle>
                    <CardDescription>
                      {order.activeQuotation
                        ? `Quotation v${order.activeQuotation.version} • Valid until ${formatDateTime(
                            order.activeQuotation.validUntil
                          )}`
                        : 'The shop owner is reviewing your documents to prepare a verified quotation.'}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {!order.activeQuotation ? (
                      <div className="rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">
                        No quotation issued yet. You will receive an email as soon as your
                        quotation and online payment link are ready.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="divide-y rounded-lg border">
                          {order.activeQuotation.lineItems.map((item) => (
                            <div
                              key={item.id}
                              className="p-3 flex items-center justify-between gap-4 text-sm"
                            >
                              <div>
                                <div className="font-medium text-foreground">
                                  {item.description}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                  {item.pageCount} page(s) × {item.copies} cop
                                  {item.copies === 1 ? 'y' : 'ies'}
                                </div>
                              </div>
                              <div className="font-medium tabular-nums">
                                {formatPaiseToInr(item.lineTotalPaise)}
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="space-y-1.5 text-sm pt-2">
                          <div className="flex justify-between text-muted-foreground">
                            <span>Printing Subtotal</span>
                            <span className="tabular-nums">
                              {formatPaiseToInr(order.activeQuotation.subtotalPaise)}
                            </span>
                          </div>
                          {order.activeQuotation.bindingTotalPaise > 0 && (
                            <div className="flex justify-between text-muted-foreground">
                              <span>Binding Charges</span>
                              <span className="tabular-nums">
                                {formatPaiseToInr(order.activeQuotation.bindingTotalPaise)}
                              </span>
                            </div>
                          )}
                          {order.activeQuotation.extraChargesPaise > 0 && (
                            <div className="flex justify-between text-muted-foreground">
                              <span>Additional Charges</span>
                              <span className="tabular-nums">
                                {formatPaiseToInr(order.activeQuotation.extraChargesPaise)}
                              </span>
                            </div>
                          )}
                          {order.activeQuotation.discountPaise > 0 && (
                            <div className="flex justify-between text-emerald-700">
                              <span>Approved Discount</span>
                              <span className="tabular-nums">
                                -{formatPaiseToInr(order.activeQuotation.discountPaise)}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between border-t pt-2 text-base font-semibold text-foreground">
                            <span>Total Payable</span>
                            <span className="tabular-nums">
                              {formatPaiseToInr(order.activeQuotation.totalAmountPaise)}
                            </span>
                          </div>
                        </div>

                        {order.activeQuotation.adminAdjustmentNote && (
                          <div className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                            Shop Note: {order.activeQuotation.adminAdjustmentNote}
                          </div>
                        )}

                        {order.canPay && (
                          <div className="pt-2">
                            <Button
                              type="button"
                              className="w-full sm:w-auto"
                              disabled={paying}
                              onClick={handlePayNow}
                            >
                              {paying ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <CreditCard className="h-4 w-4" />
                              )}
                              Pay {formatPaiseToInr(order.activeQuotation.totalAmountPaise)} Online
                            </Button>
                          </div>
                        )}

                        {order.paymentStatus === 'PAID' && (
                          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                            Payment verified. Your order is queued for printing.
                          </div>
                        )}

                        {order.activeQuotation.isExpired && order.paymentStatus !== 'PAID' && (
                          <p className="text-xs text-destructive">
                            This quotation has expired. Please contact the shop for a refreshed
                            quotation.
                          </p>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Documents */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-primary" />
                      Uploaded Documents ({order.documents.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {order.documents.map((doc) => (
                      <div key={doc.id} className="rounded-lg border p-4 text-sm space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-foreground">
                            {doc.originalFileName}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {doc.selectedPageCount} / {doc.actualPageCount} pages • {doc.copies}{' '}
                            cop{doc.copies === 1 ? 'y' : 'ies'}
                          </span>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {doc.paperSizeCode} •{' '}
                          {doc.printSide === 'DOUBLE_SIDED' ? 'Double-sided' : 'Single-sided'} •{' '}
                          {doc.printType.replaceAll('_', ' ')} • Binding: {doc.bindingCode}
                          {doc.pageSelectionType === 'CUSTOM' && doc.pageRanges
                            ? ` • Pages: ${doc.pageRanges}`
                            : ' • Entire document'}
                          {doc.colourPageRanges ? ` • Colour pages: ${doc.colourPageRanges}` : ''}
                        </div>
                        {doc.documentNotes && (
                          <div className="text-xs text-muted-foreground italic">
                            Note: {doc.documentNotes}
                          </div>
                        )}
                      </div>
                    ))}
                  </CardContent>
                </Card>

                {/* Status Timeline */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-primary" />
                      Order Status Timeline
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ol className="relative border-l ml-2 space-y-4">
                      {order.statusHistory.map((entry) => (
                        <li key={entry.id} className="ml-5">
                          <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border bg-primary" />
                          <div className="text-sm font-medium text-foreground">
                            {entry.toStatus.replaceAll('_', ' ')}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {formatDateTime(entry.createdAt)}
                            {entry.reason ? ` — ${entry.reason}` : ''}
                          </div>
                        </li>
                      ))}
                    </ol>
                  </CardContent>
                </Card>
              </div>

              {/* Right Column */}
              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Customer Details</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div className="font-medium text-foreground">{order.customer.fullName}</div>
                    <div className="text-muted-foreground">{order.customer.email}</div>
                    <div className="text-muted-foreground">{order.customer.phone}</div>
                    {order.customerNotes && (
                      <div className="pt-2 border-t text-xs text-muted-foreground">
                        Order Note: {order.customerNotes}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Pickup Instructions</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm text-muted-foreground">
                    <p className="text-foreground">{order.shop.pickupInstructions}</p>
                    <div className="flex items-start gap-2 text-xs">
                      <MapPin className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                      <span>
                        <strong className="text-foreground">{order.shop.name}</strong>
                        <br />
                        {order.shop.address}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <Clock className="h-4 w-4 text-primary shrink-0" />
                      <span>{order.shop.businessHours}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <Phone className="h-4 w-4 text-primary shrink-0" />
                      <span>{order.shop.phone}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <Mail className="h-4 w-4 text-primary shrink-0" />
                      <span>{order.shop.email}</span>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
