'use client';

import React, { useState } from 'react';
import {
  FileSpreadsheet,
  Download,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import { AdminShell, type AdminProfile } from '@/components/admin/AdminShell';
import { apiRequest, ApiClientError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface RetentionSummary {
  scanned: number;
  deleted: number;
  skippedNotExpired: number;
  skippedActiveOrder: number;
  skippedRetained: number;
  skippedDispute: number;
  failed: number;
}

function ReportsAndRetentionContent({ admin }: { admin: AdminProfile }) {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [orderStatus, setOrderStatus] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [downloading, setDownloading] = useState(false);

  const [runningRetention, setRunningRetention] = useState(false);
  const [retentionSummary, setRetentionSummary] = useState<RetentionSummary | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  async function handleDownloadExcel() {
    setDownloading(true);
    setNotice(null);
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      if (orderStatus) params.set('orderStatus', orderStatus);
      if (paymentStatus) params.set('paymentStatus', paymentStatus);

      const base =
        process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4000/api/v1';
      const url = `${base}/admin/reports/orders.xlsx${params.toString() ? `?${params.toString()}` : ''}`;

      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => null);
        throw new Error(errPayload?.error?.message || 'Failed to generate Excel report.');
      }

      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = `printflow-orders-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);

      setNotice({ type: 'success', text: 'Excel report downloaded from PostgreSQL data.' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to download Excel report.',
      });
    } finally {
      setDownloading(false);
    }
  }

  async function handleRunRetention() {
    setRunningRetention(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ summary: RetentionSummary }>('/admin/retention/run', {
        method: 'POST',
      });
      setRetentionSummary(res.summary);
      setNotice({
        type: 'success',
        text: `Retention cleanup completed: ${res.summary.deleted} file(s) erased.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to run document retention cleanup.',
      });
    } finally {
      setRunningRetention(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Reports &amp; File Retention</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Export order spreadsheets directly from PostgreSQL and manage automatic 48-hour
          file cleanup.
        </p>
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

      {/* Excel Export Card */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" />
            Export Orders to Excel (.xlsx)
          </CardTitle>
          <CardDescription>
            Generates a formatted Excel workbook with Order ID, Customer, Documents, Page
            Count, Total Copies, Quotation Amount, Payment/Print Status, and Dates.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label>From Date</Label>
              <Input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>To Date</Label>
              <Input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Order Status</Label>
              <select
                value={orderStatus}
                onChange={(e) => setOrderStatus(e.target.value)}
                className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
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
            </div>
            <div className="space-y-1.5">
              <Label>Payment Status</Label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value)}
                className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
              >
                <option value="">All Payment Statuses</option>
                <option value="NOT_INITIATED">Not Initiated</option>
                <option value="PENDING">Pending</option>
                <option value="PAID">Paid</option>
                <option value="FAILED">Failed</option>
                <option value="REFUND_PENDING">Refund Pending</option>
                <option value="REFUNDED">Refunded</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="button" onClick={handleDownloadExcel} disabled={downloading}>
              {downloading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Download Excel Report (.xlsx)
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Document Retention Card */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            48-Hour Automatic Document Retention
          </CardTitle>
          <CardDescription>
            Eligible PDFs from completed or cancelled orders are automatically erased after
            the configured retention period (48 hours default). Files on active orders,
            refund disputes, or admin retention holds are never deleted.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {admin.role === 'OWNER' ? (
            <Button
              type="button"
              variant="outline"
              disabled={runningRetention}
              onClick={handleRunRetention}
            >
              {runningRetention ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              Run Document Cleanup Now
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">
              Only a shop OWNER can manually trigger document retention cleanup.
            </p>
          )}

          {retentionSummary && (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6 text-xs">
              {[
                ['Scanned', retentionSummary.scanned],
                ['Erased', retentionSummary.deleted],
                ['Not Yet Due', retentionSummary.skippedNotExpired],
                ['Retained Hold', retentionSummary.skippedRetained],
                ['Dispute Hold', retentionSummary.skippedDispute],
                ['Failed', retentionSummary.failed],
              ].map(([label, val]) => (
                <div key={String(label)} className="rounded-lg border p-3">
                  <div className="text-muted-foreground">{label}</div>
                  <div className="text-lg font-semibold tabular-nums mt-0.5">{val}</div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminReportsPage() {
  return <AdminShell>{(admin) => <ReportsAndRetentionContent admin={admin} />}</AdminShell>;
}
