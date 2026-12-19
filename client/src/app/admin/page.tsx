'use client';

import React from 'react';
import Link from 'next/link';
import { Settings, ClipboardList, FileSpreadsheet, ArrowRight } from 'lucide-react';
import { AdminShell } from '@/components/admin/AdminShell';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function AdminDashboardPage() {
  return (
    <AdminShell>
      {(admin) => (
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Welcome back, {admin.name}
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Manage pricing rules, shop configuration, incoming orders, and Excel reports.
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            <Card>
              <CardHeader>
                <Settings className="h-5 w-5 text-primary mb-1" />
                <CardTitle className="text-base">Pricing &amp; Shop Settings</CardTitle>
                <CardDescription>
                  Configure B&amp;W/Colour page rates, paper sizes, binding charges, bulk
                  discount slabs, and 48-hour retention policy.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Link
                  href="/admin/pricing"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                >
                  Open Pricing Settings
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <ClipboardList className="h-5 w-5 text-primary mb-1" />
                <CardTitle className="text-base">Order Management</CardTitle>
                <CardDescription>
                  Live order queue, PDF review, and versioned quotation builder arrive in
                  Phase 4.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <span className="text-xs text-muted-foreground">Scheduled for Phase 4</span>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <FileSpreadsheet className="h-5 w-5 text-primary mb-1" />
                <CardTitle className="text-base">Excel Reports</CardTitle>
                <CardDescription>
                  Filtered ExcelJS order exports directly from PostgreSQL arrive in Phase 7.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <span className="text-xs text-muted-foreground">Scheduled for Phase 7</span>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
