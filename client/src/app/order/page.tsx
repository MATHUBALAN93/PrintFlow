import Link from 'next/link';
import { FileUp } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function OrderWizardShellPage() {
  return (
    <main className="min-h-screen bg-background flex items-center justify-center p-6">
      <Card className="max-w-md w-full">
        <CardHeader>
          <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-2">
            <FileUp className="h-5 w-5" />
          </div>
          <CardTitle>Start Printing Order</CardTitle>
          <CardDescription>
            The multi-PDF upload and printing preferences wizard will be built in Phase 3.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/" className="text-sm font-medium text-primary hover:underline">
            ← Back to Home
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
