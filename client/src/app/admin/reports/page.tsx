'use client';

import React from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { AdminShell } from '@/components/admin/AdminShell';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function AdminReportsShellPage() {
  return (
    <AdminShell>
      {() => (
        <Card>
          <CardHeader>
            <FileSpreadsheet className="h-5 w-5 text-primary mb-1" />
            <CardTitle>Excel Order Reports</CardTitle>
            <CardDescription>
              Filtered ExcelJS export from PostgreSQL will be implemented in Phase 7.
            </CardDescription>
          </CardHeader>
        </Card>
      )}
    </AdminShell>
  );
}
