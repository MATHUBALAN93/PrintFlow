'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Search, Loader2, AlertCircle } from 'lucide-react';
import { AdminShell } from '@/components/admin/AdminShell';
import { apiRequest, ApiClientError } from '@/lib/api-client';
import { formatDateTime, formatPaiseToInr } from '@/lib/formatters';
import { OrderStatusBadge, PaymentStatusBadge } from '@/components/customer/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { OrderStatus, PaymentStatus } from '@/types/printflow';

interface AdminOrderRow {
  id: string;
  orderNumber: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  totalEstimatedPages: number;
  createdAt: string;
  customer: {
    id: string;
    fullName: string;
    email: string;
    phone: string;
  };
  activeQuotation: {
    id: string;
    version: number;
    status: string;
    totalAmountPaise: number;
  } | null;
  _count: { documents: number };
}

function OrdersListContent() {
  const [search, setSearch] = useState('');
  const [orderStatus, setOrderStatus] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '20');
      if (search.trim()) params.set('search', search.trim());
      if (orderStatus) params.set('orderStatus', orderStatus);
      if (paymentStatus) params.set('paymentStatus', paymentStatus);
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);

      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4000/api/v1'}/admin/orders?${params.toString()}`,
        { credentials: 'include' }
      );
      const payload = await res.json();
      if (!res.ok || !payload?.success) {
        throw new ApiClientError(
          res.status,
          payload?.error?.code ?? 'LOAD_FAILED',
          payload?.error?.message ?? 'Failed to load orders.'
        );
      }
      setOrders(payload.data.orders);
      setTotalPages(payload.meta?.totalPages ?? 1);
      setTotal(payload.meta?.total ?? payload.data.orders.length);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to fetch orders.');
    } finally {
      setLoading(false);
    }
  }, [page, search, orderStatus, paymentStatus, fromDate, toDate]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  function handleClear() {
    setSearch('');
    setOrderStatus('');
    setPaymentStatus('');
    setFromDate('');
    setToDate('');
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Order Management</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Search orders by Order ID, customer name, or phone number and manage quotations.
        </p>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Search &amp; Filters</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-3" />
            <Input
              placeholder="Order ID, name, or phone..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>

          <select
            value={orderStatus}
            onChange={(e) => {
              setOrderStatus(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-md border border-input bg-card px-3 text-sm"
          >
            <option value="">All Order Statuses</option>
            <option value="NEW">New</option>
            <option value="UNDER_REVIEW">Under Review</option>
            <option value="QUOTATION_SENT">Quotation Sent</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="PROCESSING">Processing</option>
            <option value="READY_FOR_PICKUP">Ready for Pickup</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>

          <select
            value={paymentStatus}
            onChange={(e) => {
              setPaymentStatus(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-md border border-input bg-card px-3 text-sm"
          >
            <option value="">All Payment Statuses</option>
            <option value="NOT_INITIATED">Not Initiated</option>
            <option value="PENDING">Pending</option>
            <option value="PAID">Paid</option>
            <option value="FAILED">Failed</option>
            <option value="REFUND_PENDING">Refund Pending</option>
            <option value="REFUNDED">Refunded</option>
          </select>

          <Input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            aria-label="From date"
          />

          <div className="flex gap-2">
            <Input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              aria-label="To date"
            />
            <Button type="button" variant="outline" onClick={handleClear}>
              Reset
            </Button>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Orders Table */}
      <Card>
        <CardContent className="pt-6">
          {loading ? (
            <div className="flex items-center justify-center py-12 gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Loading orders...
            </div>
          ) : orders.length === 0 ? (
            <p className="text-sm text-muted-foreground py-12 text-center">
              No matching orders found.
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2.5 pr-4">Order ID</th>
                      <th className="py-2.5 pr-4">Customer</th>
                      <th className="py-2.5 pr-4">Files / Pages</th>
                      <th className="py-2.5 pr-4">Quotation</th>
                      <th className="py-2.5 pr-4">Order Status</th>
                      <th className="py-2.5 pr-4">Payment</th>
                      <th className="py-2.5 pr-4">Created</th>
                      <th className="py-2.5 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {orders.map((order) => (
                      <tr key={order.id} className="hover:bg-muted/30">
                        <td className="py-3 pr-4 font-medium">{order.orderNumber}</td>
                        <td className="py-3 pr-4">
                          <div>{order.customer.fullName}</div>
                          <div className="text-xs text-muted-foreground">
                            {order.customer.phone}
                          </div>
                        </td>
                        <td className="py-3 pr-4 text-muted-foreground">
                          {order._count.documents} PDF • {order.totalEstimatedPages} pp
                        </td>
                        <td className="py-3 pr-4 tabular-nums">
                          {order.activeQuotation
                            ? `${formatPaiseToInr(order.activeQuotation.totalAmountPaise)} (v${order.activeQuotation.version})`
                            : '—'}
                        </td>
                        <td className="py-3 pr-4">
                          <OrderStatusBadge status={order.orderStatus} />
                        </td>
                        <td className="py-3 pr-4">
                          <PaymentStatusBadge status={order.paymentStatus} />
                        </td>
                        <td className="py-3 pr-4 text-xs text-muted-foreground">
                          {formatDateTime(order.createdAt)}
                        </td>
                        <td className="py-3 text-right">
                          <Link
                            href={`/admin/orders/${order.id}`}
                            className="text-sm font-medium text-primary hover:underline"
                          >
                            Manage →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between pt-4 mt-4 border-t text-xs text-muted-foreground">
                <span>
                  Showing page {page} of {totalPages} ({total} total orders)
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminOrdersPage() {
  return <AdminShell>{() => <OrdersListContent />}</AdminShell>;
}
