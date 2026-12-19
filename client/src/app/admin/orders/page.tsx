'use client';

import React from 'react';
import { ClipboardList } from 'lucide-react';
import { AdminShell } from '@/components/admin/AdminShell';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function AdminOrdersShellPage() {
  return (
    <AdminShell>
      {() => (
        <Card>
          <CardHeader>
            <ClipboardList className="h-5 w-5 text-primary mb-1" />
            <CardTitle>Order Management</CardTitle>
            <CardDescription>
              Order search, PDF review, status updates, and versioned quotation builder
              will be implemented in Phase 4.
            </CardDescription>
          </CardHeader>
        </Card>
      )}
    </AdminShell>
  );
}
