'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, Printer, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function TrackOrderLookupPage() {
  const router = useRouter();
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmed = input.trim();
    const match = /([a-f0-9]{64})/i.exec(trimmed);
    if (!match) {
      setError(
        'Please paste the full tracking link or 64-character tracking token from your order email.'
      );
      return;
    }

    router.push(`/track/${match[1].toLowerCase()}`);
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-semibold text-foreground">
            <span className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center">
              <Printer className="h-4 w-4" />
            </span>
            <span>PrintFlow</span>
          </Link>
          <Link href="/order" className="text-sm font-medium text-primary hover:underline">
            Start New Print Order →
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <Card className="max-w-md w-full">
          <CardHeader>
            <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-2">
              <Search className="h-5 w-5" />
            </div>
            <CardTitle>Track Your Print Order</CardTitle>
            <CardDescription>
              Paste the secure tracking link or token sent to your email after placing an
              order.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleLookup} className="space-y-4">
              {error && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {error}
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="trackingInput">Tracking Link or Token</Label>
                <Input
                  id="trackingInput"
                  placeholder="https://.../track/..."
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full">
                View Order Status
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
