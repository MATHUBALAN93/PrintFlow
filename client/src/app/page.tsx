'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  FileText,
  Printer,
  CheckCircle2,
  Clock,
  CreditCard,
  ArrowRight,
  Search,
  ShieldCheck,
  MapPin,
  Phone,
  Mail,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ShopPublicConfig } from '@/types/printflow';

export default function HomePage() {
  const [shop, setShop] = useState<ShopPublicConfig | null>(null);
  const photographyUrl = process.env.NEXT_PUBLIC_PHOTOGRAPHY_SITE_URL;

  useEffect(() => {
    apiRequest<ShopPublicConfig>('/shop/config')
      .then((cfg) => setShop(cfg))
      .catch(() => undefined);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* Header */}
      <header className="border-b bg-card/90 backdrop-blur sticky top-0 z-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 font-semibold text-foreground">
            <span className="h-9 w-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center">
              <Printer className="h-5 w-5" />
            </span>
            <span className="text-lg tracking-tight">{shop?.name ?? 'PrintFlow'}</span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm text-muted-foreground">
            <a href="#services" className="hover:text-foreground transition-colors">
              Printing Services
            </a>
            <a href="#how-it-works" className="hover:text-foreground transition-colors">
              How It Works
            </a>
            <a href="#contact" className="hover:text-foreground transition-colors">
              Contact
            </a>
            {photographyUrl && (
              <a
                href={photographyUrl}
                target="_blank"
                rel="noreferrer"
                className="hover:text-foreground transition-colors"
              >
                Photography Studio
              </a>
            )}
          </nav>

          <div className="flex items-center gap-3">
            <Link
              href="/track"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground px-3 py-2 rounded-md border bg-card"
            >
              <Search className="h-4 w-4" />
              Track Order
            </Link>
            <Link
              href="/order"
              className="inline-flex items-center gap-1.5 text-sm font-medium bg-primary text-primary-foreground px-4 py-2 rounded-md shadow-sm hover:bg-primary/90 transition-colors"
            >
              Start Printing
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 py-16 sm:py-24">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs font-medium text-muted-foreground mb-6">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              Skip the counter queue for large 100–500+ page documents
            </div>
            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-foreground leading-tight">
              Upload your PDFs online. Collect crisp printouts when ready.
            </h1>
            <p className="mt-5 text-lg text-muted-foreground leading-relaxed">
              Send single or multi-document printing jobs from anywhere, choose exact
              page ranges and binding preferences, receive a verified shop quotation,
              and pay securely online.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                href="/order"
                className="inline-flex items-center gap-2 rounded-md bg-primary px-6 py-3 text-base font-medium text-primary-foreground shadow-sm hover:bg-primary/90 transition-colors"
              >
                Start Printing Order
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/track"
                className="inline-flex items-center gap-2 rounded-md border bg-card px-6 py-3 text-base font-medium text-foreground hover:bg-muted transition-colors"
              >
                Track Existing Order
              </Link>
            </div>
          </div>
        </section>

        {/* Benefits / Services */}
        <section id="services" className="border-t bg-card py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="text-2xl font-semibold tracking-tight">
              Built for Fast, Accurate Bulk &amp; Everyday Printing
            </h2>
            <p className="mt-2 text-muted-foreground">
              No waiting at the counter while large files are checked and printed.
            </p>
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardHeader>
                  <Clock className="h-5 w-5 text-primary mb-2" />
                  <CardTitle className="text-base">Zero Queue Waiting</CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  Upload 100–500+ page PDFs from home or campus and walk in only when
                  your order is ready.
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <FileText className="h-5 w-5 text-primary mb-2" />
                  <CardTitle className="text-base">Per-Document Controls</CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  Configure single/double-sided, B&amp;W or colour, paper size, custom
                  page ranges, and spiral binding per file.
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CreditCard className="h-5 w-5 text-primary mb-2" />
                  <CardTitle className="text-base">Verified Quotations</CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  Receive an itemized quotation from the shop with transparent bulk
                  discounts and Razorpay online payment.
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CheckCircle2 className="h-5 w-5 text-primary mb-2" />
                  <CardTitle className="text-base">Live Token Tracking</CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  Follow every stage from review to pickup via email updates and a
                  private tokenized tracking link.
                </CardContent>
              </Card>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="border-t py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="text-2xl font-semibold tracking-tight">How It Works</h2>
            <div className="mt-8 grid gap-6 md:grid-cols-4">
              {[
                ['1. Upload PDFs', 'Add one or more PDF files. Page counts are verified automatically.'],
                ['2. Set Preferences', 'Choose paper size, sides, colour mode, page ranges, copies, and binding.'],
                ['3. Review & Pay', 'Receive your shop-confirmed quotation by email and pay securely via Razorpay.'],
                ['4. Collect Ready Prints', 'Get notified the moment printing finishes and collect at our shop counter.'],
              ].map(([title, desc]) => (
                <div key={title} className="rounded-xl border bg-card p-6">
                  <div className="font-semibold text-foreground">{title}</div>
                  <p className="mt-2 text-sm text-muted-foreground">{desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Contact */}
        <section id="contact" className="border-t bg-card py-12">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6">
            <div className="space-y-2">
              <h3 className="text-lg font-semibold">
                {shop?.name ?? 'Shop Pickup & Support'}
              </h3>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-primary" />
                  {shop?.address ?? 'Shop pickup counter'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-primary" />
                  {shop?.businessHours ?? 'Business hours configured in Admin'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="h-4 w-4 text-primary" />
                  {shop?.phone ?? 'Contact via Admin config'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-4 w-4 text-primary" />
                  {shop?.email ?? 'Support email'}
                </span>
              </div>
            </div>
            <Link
              href="/admin"
              className="text-sm font-medium text-muted-foreground hover:text-foreground shrink-0"
            >
              Shop Owner Portal →
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
