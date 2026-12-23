'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Loader2, AlertCircle } from 'lucide-react';
import { AdminShell, type AdminProfile } from '@/components/admin/AdminShell';
import { apiRequest, ApiClientError } from '@/lib/api-client';
import { formatDateTime, formatPaiseToInr } from '@/lib/formatters';
import { OrderStatusBadge, PaymentStatusBadge } from '@/components/customer/StatusBadge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { OrderStatus, PaymentStatus } from '@/types/printflow';

interface DashboardSummaryResponse {
  cards: {
    totalToday: number;
    newCount: number;
    quotationsPending: number;
    paymentsPending: number;
    paidCount: number;
    processingCount: number;
    readyForPickupCount: number;
    completedCount: number;
  };
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    orderStatus: OrderStatus;
    paymentStatus: PaymentStatus;
    totalEstimatedPages: number;
    createdAt: string;
    customer: { fullName: string; phone: string; email: string };
    activeQuotation: { version: number; totalAmountPaise: number; status: string } | null;
    _count: { documents: number };
  }>;
}

function DashboardContent({ admin }: { admin: AdminProfile }) {
  const [data, setData] = useState<DashboardSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<DashboardSummaryResponse>('/admin/dashboard/summary')
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch((err) => {
        setError(
          err instanceof ApiClientError ? err.message : 'Unable to load dashboard summary.'
        );
        setLoading(false);
      });
  }, []);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-12">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        Loading dashboard summary...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center gap-2">
        <AlertCircle className="h-4 w-4 shrink-0" />
        {error ?? 'Dashboard unavailable.'}
      </div>
    );
  }

  const statCards = [
    ['Total Orders Today', data.cards.totalToday],
    ['New Requests', data.cards.newCount],
    ['Quotations Pending', data.cards.quotationsPending],
    ['Payments Pending', data.cards.paymentsPending],
    ['Paid Orders', data.cards.paidCount],
    ['Orders Processing', data.cards.processingCount],
    ['Ready for Pickup', data.cards.readyForPickupCount],
    ['Completed Orders', data.cards.completedCount],
  ] as const;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Welcome, {admin.name}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Live overview of incoming print requests, payments, and pickup readiness.
          </p>
        </div>
        <Link
          href="/admin/orders"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          View All Orders
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {/* 8 Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map(([label, value]) => (
          <Card key={label}>
            <CardHeader className="pb-2">
              <CardDescription>{label}</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      {/* Recent Orders */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Recent Orders</CardTitle>
            <CardDescription>Latest printing requests received by the shop.</CardDescription>
          </div>
          <Link
            href="/admin/orders"
            className="text-sm font-medium text-primary hover:underline"
          >
            Manage Orders →
          </Link>
        </CardHeader>
        <CardContent>
          {data.recentOrders.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No orders received yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2.5 pr-4">Order ID</th>
                    <th className="py-2.5 pr-4">Customer</th>
                    <th className="py-2.5 pr-4">Docs / Pages</th>
                    <th className="py-2.5 pr-4">Quote</th>
                    <th className="py-2.5 pr-4">Order Status</th>
                    <th className="py-2.5 pr-4">Payment</th>
                    <th className="py-2.5 pr-4">Created</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.recentOrders.map((order) => (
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
                          ? formatPaiseToInr(order.activeQuotation.totalAmountPaise)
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
                          Open →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminDashboardPage() {
  return <AdminShell>{(admin) => <DashboardContent admin={admin} />}</AdminShell>;
}
