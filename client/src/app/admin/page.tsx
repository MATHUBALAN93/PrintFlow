import Link from 'next/link';
import { Shield } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function AdminShellPage() {
  return (
    <main className="min-h-screen bg-background flex items-center justify-center p-6">
      <Card className="max-w-md w-full">
        <CardHeader>
          <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-2">
            <Shield className="h-5 w-5" />
          </div>
          <CardTitle>PrintFlow Admin Portal</CardTitle>
          <CardDescription>
            Authentication, dashboard analytics, pricing settings, and order management
            will be enabled in Phases 2 and 4.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href="/"
            className="text-sm font-medium text-primary hover:underline"
          >
            ← Back to Customer Portal
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
