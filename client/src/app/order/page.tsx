'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Printer,
  Upload,
  FileText,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  ArrowLeft,
  Copy,
  Check,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api-client';
import { validatePageRangesClient } from '@/lib/pageRange';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type {
  PageSelectionType,
  PrintSide,
  PrintType,
  ShopPublicConfig,
  UploadedPdfDraft,
} from '@/types/printflow';

const customerSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(150),
  email: z.string().trim().email('Enter a valid email address').max(150),
  phone: z
    .string()
    .trim()
    .regex(/^[+\d\s()-]{7,20}$/, 'Enter a valid phone number'),
  customerNotes: z.string().trim().max(1500).optional(),
});

type CustomerFormValues = z.infer<typeof customerSchema>;

interface OrderConfirmationResult {
  orderId: string;
  orderNumber: string;
  trackingToken: string;
  paymentRequired?: boolean;
  trackingUrl: string;
  totalEstimatedPages: number;
}

const DEFAULT_CONFIG: ShopPublicConfig = {
  name: 'PrintFlow Print Shop',
  email: 'shop@example.com',
  phone: '+91 00000 00000',
  address: 'Shop Address',
  businessHours: 'Mon-Sat: 9:00 AM - 8:30 PM',
  pickupInstructions: 'Bring your Order ID at pickup.',
  supportsMixedPrint: false,
  maxFileSizeMb: 50,
  maxFilesPerOrder: 10,
  paperSizes: [
    { code: 'A4', label: 'A4' },
    { code: 'A3', label: 'A3' },
    { code: 'LEGAL', label: 'Legal' },
  ],
  bindingOptions: [{ code: 'NONE', label: 'No Binding' }],
};

function uploadFileWithProgress(
  signedUrl: string,
  file: File,
  onProgress: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', signedUrl, true);
    xhr.setRequestHeader('Content-Type', 'application/pdf');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else {
        reject(new Error(`Storage upload failed (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during PDF upload.'));
    xhr.onabort = () => reject(new Error('Upload was cancelled.'));
    xhr.send(file);
  });
}

function OrderWizardInner() {
  const searchParams = useSearchParams();
  const sourceChannel = searchParams.get('source') || 'direct';

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [shopConfig, setShopConfig] = useState<ShopPublicConfig>(DEFAULT_CONFIG);
  const [draftSessionToken, setDraftSessionToken] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [customerData, setCustomerData] = useState<CustomerFormValues>({
    fullName: '',
    email: '',
    phone: '',
    customerNotes: '',
  });

  const [docs, setDocs] = useState<UploadedPdfDraft[]>([]);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [confirmation, setConfirmation] = useState<OrderConfirmationResult | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors: customerErrors },
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: customerData,
  });

  useEffect(() => {
    apiRequest<ShopPublicConfig>('/shop/config')
      .then((cfg) => setShopConfig(cfg))
      .catch(() => undefined);

    apiRequest<{ draftSessionToken: string; maxFileSizeMb: number; maxFilesPerOrder: number }>(
      '/uploads/session',
      { method: 'POST' }
    )
      .then((session) => setDraftSessionToken(session.draftSessionToken))
      .catch((err) => {
        setSessionError(
          err instanceof ApiClientError
            ? err.message
            : 'Upload service is temporarily unavailable. Check backend/database setup.'
        );
      });
  }, []);

  const readyDocs = useMemo(() => docs.filter((d) => d.status === 'ready'), [docs]);
  const hasUploading = useMemo(
    () => docs.some((d) => d.status === 'uploading' || d.status === 'verifying'),
    [docs]
  );

  function computeSelectedPages(doc: UploadedPdfDraft): {
    valid: boolean;
    pages: number;
    error?: string;
  } {
    const total = doc.actualPageCount ?? 0;
    if (doc.pageSelectionType === 'ALL') {
      return { valid: total > 0, pages: total };
    }
    const res = validatePageRangesClient(doc.pageRanges, total);
    return { valid: res.valid, pages: res.totalSelectedPages, error: res.error };
  }

  const estimatedTotalPages = useMemo(() => {
    return readyDocs.reduce((sum, doc) => {
      const sel = computeSelectedPages(doc);
      return sum + (sel.valid ? sel.pages * doc.copies : 0);
    }, 0);
  }, [readyDocs]);

  function onCustomerStepNext(values: CustomerFormValues) {
    setCustomerData(values);
    setGlobalError(null);
    setStep(2);
  }

  async function handleFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setGlobalError(null);

    if (!draftSessionToken) {
      setGlobalError(sessionError || 'Upload session not initialized yet.');
      return;
    }

    const files = Array.from(fileList);
    if (docs.length + files.length > shopConfig.maxFilesPerOrder) {
      setGlobalError(`You can upload up to ${shopConfig.maxFilesPerOrder} PDF files per order.`);
      return;
    }

    for (const file of files) {
      const localId = crypto.randomUUID();
      const maxBytes = shopConfig.maxFileSizeMb * 1024 * 1024;

      if (
        file.type !== 'application/pdf' &&
        !file.name.toLowerCase().endsWith('.pdf')
      ) {
        setDocs((prev) => [
          ...prev,
          {
            localId,
            fileName: file.name,
            fileSizeBytes: file.size,
            uploadProgress: 0,
            status: 'error',
            errorMessage: 'Unsupported file format. Only PDF files are accepted.',
            printSide: 'SINGLE_SIDED',
            printType: 'BLACK_AND_WHITE',
            paperSizeCode: shopConfig.paperSizes[0]?.code ?? 'A4',
            bindingCode: shopConfig.bindingOptions[0]?.code ?? 'NONE',
            copies: 1,
            pageSelectionType: 'ALL',
            pageRanges: '',
            colourPageRanges: '',
            documentNotes: '',
          },
        ]);
        continue;
      }

      if (file.size > maxBytes) {
        setDocs((prev) => [
          ...prev,
          {
            localId,
            fileName: file.name,
            fileSizeBytes: file.size,
            uploadProgress: 0,
            status: 'error',
            errorMessage: `File exceeds the ${shopConfig.maxFileSizeMb} MB limit.`,
            printSide: 'SINGLE_SIDED',
            printType: 'BLACK_AND_WHITE',
            paperSizeCode: shopConfig.paperSizes[0]?.code ?? 'A4',
            bindingCode: shopConfig.bindingOptions[0]?.code ?? 'NONE',
            copies: 1,
            pageSelectionType: 'ALL',
            pageRanges: '',
            colourPageRanges: '',
            documentNotes: '',
          },
        ]);
        continue;
      }

      setDocs((prev) => [
        ...prev,
        {
          localId,
          fileName: file.name,
          fileSizeBytes: file.size,
          uploadProgress: 0,
          status: 'uploading',
          printSide: 'SINGLE_SIDED',
          printType: 'BLACK_AND_WHITE',
          paperSizeCode: shopConfig.paperSizes[0]?.code ?? 'A4',
          bindingCode: shopConfig.bindingOptions[0]?.code ?? 'NONE',
          copies: 1,
          pageSelectionType: 'ALL',
          pageRanges: '',
          colourPageRanges: '',
          documentNotes: '',
        },
      ]);

      try {
        const signed = await apiRequest<{ signedUrl: string; storagePath: string }>(
          '/uploads/signed-url',
          {
            method: 'POST',
            body: JSON.stringify({
              draftSessionToken,
              fileName: file.name,
              fileSizeBytes: file.size,
              mimeType: 'application/pdf',
            }),
          }
        );

        await uploadFileWithProgress(signed.signedUrl, file, (pct) => {
          setDocs((prev) =>
            prev.map((d) => (d.localId === localId ? { ...d, uploadProgress: pct } : d))
          );
        });

        setDocs((prev) =>
          prev.map((d) => (d.localId === localId ? { ...d, status: 'verifying' } : d))
        );

        const finalized = await apiRequest<{
          documentId: string;
          originalFileName: string;
          fileSizeBytes: number;
          actualPageCount: number;
        }>('/uploads/finalize', {
          method: 'POST',
          body: JSON.stringify({
            draftSessionToken,
            storagePath: signed.storagePath,
            originalFileName: file.name,
          }),
        });

        setDocs((prev) =>
          prev.map((d) =>
            d.localId === localId
              ? {
                  ...d,
                  documentId: finalized.documentId,
                  fileName: finalized.originalFileName,
                  actualPageCount: finalized.actualPageCount,
                  status: 'ready',
                }
              : d
          )
        );
      } catch (err) {
        const msg =
          err instanceof ApiClientError || err instanceof Error
            ? err.message
            : 'Upload failed.';
        setDocs((prev) =>
          prev.map((d) =>
            d.localId === localId ? { ...d, status: 'error', errorMessage: msg } : d
          )
        );
      }
    }
  }

  async function handleRemoveDocument(doc: UploadedPdfDraft) {
    setDocs((prev) => prev.filter((d) => d.localId !== doc.localId));
    if (doc.documentId && draftSessionToken) {
      await apiRequest(`/uploads/${doc.documentId}`, {
        method: 'DELETE',
        body: JSON.stringify({ draftSessionToken }),
      }).catch(() => undefined);
    }
  }

  function updateDocField<K extends keyof UploadedPdfDraft>(
    localId: string,
    key: K,
    value: UploadedPdfDraft[K]
  ) {
    setDocs((prev) =>
      prev.map((d) => (d.localId === localId ? { ...d, [key]: value } : d))
    );
  }

  function validatePreferencesStep(): boolean {
    setGlobalError(null);
    if (readyDocs.length === 0) {
      setGlobalError('Upload at least one valid PDF before proceeding.');
      return false;
    }

    for (const doc of readyDocs) {
      if (doc.copies < 1 || doc.copies > 500) {
        setGlobalError(`Copies for "${doc.fileName}" must be between 1 and 500.`);
        return false;
      }
      const sel = computeSelectedPages(doc);
      if (!sel.valid) {
        setGlobalError(`Invalid page selection in "${doc.fileName}": ${sel.error}`);
        return false;
      }
      if (
        doc.printType === 'MIXED' &&
        doc.colourPageRanges.trim().length > 0 &&
        doc.actualPageCount
      ) {
        const colourCheck = validatePageRangesClient(
          doc.colourPageRanges,
          doc.actualPageCount
        );
        if (!colourCheck.valid) {
          setGlobalError(`Invalid colour page range in "${doc.fileName}": ${colourCheck.error}`);
          return false;
        }
      }
    }
    return true;
  }

  const [estimate, setEstimate] = React.useState<{
    payable: boolean;
    totalAmountPaise: number;
    printPaise: number;
    bindingPaise: number;
    discountPaise: number;
  } | null>(null);
  const rupees = (paise: number) => `₹${(paise / 100).toFixed(2)}`;

  function documentPayload() {
    return readyDocs.map((d) => ({
      documentId: d.documentId,
      printSide: d.printSide,
      printType: d.printType,
      paperSizeCode: d.paperSizeCode,
      bindingCode: d.bindingCode,
      copies: d.copies,
      pageSelectionType: d.pageSelectionType,
      pageRanges: d.pageSelectionType === 'CUSTOM' ? d.pageRanges.trim() : null,
      colourPageRanges:
        d.printType === 'MIXED' && d.colourPageRanges.trim() ? d.colourPageRanges.trim() : null,
      documentNotes: d.documentNotes.trim() || null,
    }));
  }

  React.useEffect(() => {
    if (step !== 4 || !draftSessionToken) return;
    setEstimate(null);
    apiRequest<NonNullable<typeof estimate>>('/orders/estimate', {
      method: 'POST',
      body: JSON.stringify({ draftSessionToken, documents: documentPayload() }),
    })
      .then(setEstimate)
      .catch(() => setGlobalError('Unable to calculate the total. Check your preferences.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, draftSessionToken]);

  async function handleSubmitOrder() {
    if (!draftSessionToken) return;
    if (!validatePreferencesStep()) return;

    setSubmittingOrder(true);
    setGlobalError(null);
    try {
      const result = await apiRequest<OrderConfirmationResult>('/orders', {
        method: 'POST',
        body: JSON.stringify({
          draftSessionToken,
          customer: {
            fullName: customerData.fullName,
            email: customerData.email,
            phone: customerData.phone,
          },
          customerNotes: customerData.customerNotes?.trim() || null,
          sourceChannel,
          documents: documentPayload(),
        }),
      });
      if (result.paymentRequired) {
        window.location.assign(`/track/${result.trackingToken}?pay=1`);
        return;
      }
      setConfirmation(result);
    } catch (err) {
      setGlobalError(
        err instanceof ApiClientError ? err.message : 'Unable to submit order.'
      );
    } finally {
      setSubmittingOrder(false);
    }
  }

  if (confirmation) {
    const localTrackPath = `/track/${confirmation.trackingToken}`;
    const fullTrackUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${localTrackPath}`
        : confirmation.trackingUrl;

    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <Card className="max-w-lg w-full">
          <CardHeader>
            <div className="h-11 w-11 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mb-2">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <CardTitle>Order Submitted Successfully</CardTitle>
            <CardDescription>
              Your PDFs have been received. Our shop will review your preferences and send a
              verified quotation shortly.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="rounded-lg border bg-muted/40 p-4 space-y-1">
              <div className="text-xs text-muted-foreground uppercase tracking-wider">
                Order ID
              </div>
              <div className="text-xl font-bold text-foreground">
                {confirmation.orderNumber}
              </div>
              <div className="text-xs text-muted-foreground">
                Estimated printable pages: {confirmation.totalEstimatedPages}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Private Order Tracking Link</Label>
              <div className="flex gap-2">
                <Input readOnly value={fullTrackUrl} className="text-xs" />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard?.writeText(fullTrackUrl);
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2000);
                  }}
                >
                  {copiedLink ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Save this link to check order status, view your quotation, and pay online.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <Link
                href={localTrackPath}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Track Order Now
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/"
                className="inline-flex items-center justify-center rounded-md border bg-card px-4 py-2.5 text-sm font-medium hover:bg-muted"
              >
                Back to Home
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-semibold text-foreground">
            <span className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center">
              <Printer className="h-4 w-4" />
            </span>
            <span>{shopConfig.name}</span>
          </Link>
          <span className="text-xs text-muted-foreground">Step {step} of 4</span>
        </div>
      </header>

      <main className="flex-1 mx-auto max-w-4xl w-full px-4 sm:px-6 py-8 space-y-6">
        {/* Progress Stepper */}
        <div className="grid grid-cols-4 gap-2 text-xs">
          {[
            [1, 'Customer Details'],
            [2, 'Upload PDFs'],
            [3, 'Print Preferences'],
            [4, 'Review & Submit'],
          ].map(([num, label]) => (
            <div
              key={num}
              className={`rounded-lg border px-3 py-2 font-medium text-center ${
                step === num
                  ? 'border-primary bg-primary/10 text-primary'
                  : step > Number(num)
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'bg-card text-muted-foreground'
              }`}
            >
              {num}. {label}
            </div>
          ))}
        </div>

        {(globalError || sessionError) && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{globalError || sessionError}</span>
          </div>
        )}

        {/* STEP 1: Customer Details */}
        {step === 1 && (
          <Card>
            <CardHeader>
              <CardTitle>Your Contact Details</CardTitle>
              <CardDescription>
                No account needed. We will send your quotation, payment link, and pickup
                notifications to this email.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit(onCustomerStepNext)} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="fullName">Full Name</Label>
                  <Input
                    id="fullName"
                    placeholder="e.g. Priya Sharma"
                    {...register('fullName')}
                  />
                  {customerErrors.fullName && (
                    <p className="text-xs text-destructive">
                      {customerErrors.fullName.message}
                    </p>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="email">Email Address</Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="you@example.com"
                      {...register('email')}
                    />
                    {customerErrors.email && (
                      <p className="text-xs text-destructive">
                        {customerErrors.email.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="phone">Phone Number</Label>
                    <Input
                      id="phone"
                      placeholder="+91 98765 43210"
                      {...register('phone')}
                    />
                    {customerErrors.phone && (
                      <p className="text-xs text-destructive">
                        {customerErrors.phone.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="customerNotes">Order Notes (Optional)</Label>
                  <Input
                    id="customerNotes"
                    placeholder="Any overall pickup timing or special instructions"
                    {...register('customerNotes')}
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <Button type="submit">
                    Continue to Upload PDFs
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {/* STEP 2: Document Upload */}
        {step === 2 && (
          <Card>
            <CardHeader>
              <CardTitle>Upload PDF Documents</CardTitle>
              <CardDescription>
                Upload up to {shopConfig.maxFilesPerOrder} PDF files (max{' '}
                {shopConfig.maxFileSizeMb} MB each). File content and exact page count are
                verified automatically.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-muted/20 px-6 py-10 text-center cursor-pointer hover:border-primary/60 hover:bg-primary/5 transition-colors">
                <Upload className="h-8 w-8 text-primary mb-2" />
                <span className="text-sm font-medium text-foreground">
                  Click to choose PDF files
                </span>
                <span className="text-xs text-muted-foreground mt-1">
                  Only genuine PDFs are accepted • Multiple files supported
                </span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleFilesSelected(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>

              {docs.length > 0 && (
                <div className="space-y-3">
                  {docs.map((doc) => (
                    <div
                      key={doc.localId}
                      className="rounded-lg border bg-card p-4 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FileText className="h-4 w-4 text-primary shrink-0" />
                          <span className="text-sm font-medium truncate">
                            {doc.fileName}
                          </span>
                          <span className="text-xs text-muted-foreground shrink-0">
                            ({(doc.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB)
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {doc.status === 'ready' && (
                            <Badge variant="success">{doc.actualPageCount} pages</Badge>
                          )}
                          {doc.status === 'verifying' && (
                            <Badge variant="secondary">Verifying PDF...</Badge>
                          )}
                          {doc.status === 'error' && (
                            <Badge variant="destructive">Failed</Badge>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRemoveDocument(doc)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </div>

                      {doc.status === 'uploading' && (
                        <div className="w-full h-2 rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full bg-primary transition-all"
                            style={{ width: `${doc.uploadProgress}%` }}
                          />
                        </div>
                      )}

                      {doc.errorMessage && (
                        <p className="text-xs text-destructive">{doc.errorMessage}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-between pt-2">
                <Button type="button" variant="outline" onClick={() => setStep(1)}>
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
                <Button
                  type="button"
                  disabled={readyDocs.length === 0 || hasUploading}
                  onClick={() => {
                    setGlobalError(null);
                    setStep(3);
                  }}
                >
                  Configure Printing Preferences
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* STEP 3: Per-Document Printing Preferences */}
        {step === 3 && (
          <div className="space-y-5">
            <Card>
              <CardHeader>
                <CardTitle>Printing Preferences</CardTitle>
                <CardDescription>
                  Choose independent printing options for each uploaded PDF. Final pricing is
                  confirmed by the shop owner.
                </CardDescription>
              </CardHeader>
            </Card>

            {readyDocs.map((doc, idx) => {
              const sel = computeSelectedPages(doc);
              return (
                <Card key={doc.localId}>
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="text-base">
                        {idx + 1}. {doc.fileName}
                      </CardTitle>
                      <Badge variant="outline">{doc.actualPageCount} total pages</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label>Print Side</Label>
                      <select
                        value={doc.printSide}
                        onChange={(e) =>
                          updateDocField(doc.localId, 'printSide', e.target.value as PrintSide)
                        }
                        className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                      >
                        <option value="SINGLE_SIDED">Single-sided</option>
                        <option value="DOUBLE_SIDED">Double-sided</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <Label>Print Type</Label>
                      <select
                        value={doc.printType}
                        onChange={(e) =>
                          updateDocField(doc.localId, 'printType', e.target.value as PrintType)
                        }
                        className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                      >
                        <option value="BLACK_AND_WHITE">Black &amp; White</option>
                        <option value="COLOUR">Colour</option>
                        {shopConfig.supportsMixedPrint && (
                          <option value="MIXED">Mixed Colour &amp; B&amp;W</option>
                        )}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <Label>Paper Size</Label>
                      <select
                        value={doc.paperSizeCode}
                        onChange={(e) =>
                          updateDocField(doc.localId, 'paperSizeCode', e.target.value)
                        }
                        className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                      >
                        {shopConfig.paperSizes.map((ps) => (
                          <option key={ps.code} value={ps.code}>
                            {ps.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <Label>Copies</Label>
                      <Input
                        type="number"
                        min={1}
                        max={500}
                        value={doc.copies}
                        onChange={(e) =>
                          updateDocField(
                            doc.localId,
                            'copies',
                            Math.max(1, Number(e.target.value) || 1)
                          )
                        }
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label>Binding</Label>
                      <select
                        value={doc.bindingCode}
                        onChange={(e) =>
                          updateDocField(doc.localId, 'bindingCode', e.target.value)
                        }
                        className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                      >
                        {shopConfig.bindingOptions.map((b) => (
                          <option key={b.code} value={b.code}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <Label>Page Selection</Label>
                      <select
                        value={doc.pageSelectionType}
                        onChange={(e) =>
                          updateDocField(
                            doc.localId,
                            'pageSelectionType',
                            e.target.value as PageSelectionType
                          )
                        }
                        className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                      >
                        <option value="ALL">Entire document ({doc.actualPageCount} pages)</option>
                        <option value="CUSTOM">Custom page ranges</option>
                      </select>
                    </div>

                    {doc.pageSelectionType === 'CUSTOM' && (
                      <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                        <Label>Custom Page Ranges (e.g. 1-10, 20-30, 45-50)</Label>
                        <Input
                          placeholder={`1-${doc.actualPageCount}`}
                          value={doc.pageRanges}
                          onChange={(e) =>
                            updateDocField(doc.localId, 'pageRanges', e.target.value)
                          }
                        />
                        {sel.error ? (
                          <p className="text-xs text-destructive">{sel.error}</p>
                        ) : (
                          <p className="text-xs text-emerald-700">
                            {sel.pages} page(s) selected out of {doc.actualPageCount}.
                          </p>
                        )}
                      </div>
                    )}

                    {doc.printType === 'MIXED' && (
                      <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                        <Label>Colour Page Ranges (Optional, e.g. 1-5, 12)</Label>
                        <Input
                          placeholder="Leave blank if you want the shop to check and quote manually"
                          value={doc.colourPageRanges}
                          onChange={(e) =>
                            updateDocField(doc.localId, 'colourPageRanges', e.target.value)
                          }
                        />
                      </div>
                    )}

                    <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                      <Label>Document Notes (Optional)</Label>
                      <Input
                        placeholder="e.g. Print cover page on thicker sheet"
                        value={doc.documentNotes}
                        onChange={(e) =>
                          updateDocField(doc.localId, 'documentNotes', e.target.value)
                        }
                      />
                    </div>
                  </CardContent>
                </Card>
              );
            })}

            <div className="flex justify-between">
              <Button type="button" variant="outline" onClick={() => setStep(2)}>
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
              <Button
                type="button"
                onClick={() => {
                  if (validatePreferencesStep()) {
                    setStep(4);
                  }
                }}
              >
                Review Order
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4: Order Review */}
        {step === 4 && (
          <Card>
            <CardHeader>
              <CardTitle>Review Your Order</CardTitle>
              <CardDescription>
                Verify all documents and preferences before submitting.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="rounded-lg border p-4 text-sm space-y-1">
                <div className="font-semibold text-foreground">{customerData.fullName}</div>
                <div className="text-muted-foreground">
                  {customerData.email} • {customerData.phone}
                </div>
                {customerData.customerNotes && (
                  <div className="text-xs text-muted-foreground pt-1">
                    Note: {customerData.customerNotes}
                  </div>
                )}
              </div>

              <div className="space-y-3">
                {readyDocs.map((doc) => {
                  const sel = computeSelectedPages(doc);
                  return (
                    <div key={doc.localId} className="rounded-lg border p-4 text-sm">
                      <div className="flex justify-between font-medium">
                        <span>{doc.fileName}</span>
                        <span>
                          {sel.pages} / {doc.actualPageCount} pages × {doc.copies} cop
                          {doc.copies === 1 ? 'y' : 'ies'}
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        {doc.paperSizeCode} •{' '}
                        {doc.printSide === 'DOUBLE_SIDED' ? 'Double-sided' : 'Single-sided'} •{' '}
                        {doc.printType.replaceAll('_', ' ')} • Binding: {doc.bindingCode}
                        {doc.pageSelectionType === 'CUSTOM'
                          ? ` • Pages: ${doc.pageRanges}`
                          : ' • Entire document'}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
                <div className="font-semibold">
                  Estimated Total Printable Pages: {estimatedTotalPages}
                </div>
                {!estimate ? (
                  <p className="mt-1">Calculating total…</p>
                ) : estimate.payable ? (
                  <div className="mt-2 space-y-1">
                    <div>Printing: {rupees(estimate.printPaise)}</div>
                    <div>Binding: {rupees(estimate.bindingPaise)}</div>
                    {estimate.discountPaise > 0 && <div>Discount: -{rupees(estimate.discountPaise)}</div>}
                    <div className="text-lg font-bold">Total: {rupees(estimate.totalAmountPaise)}</div>
                  </div>
                ) : (
                  <p className="mt-1 text-xs">
                    This order needs a manual price. The shop will send you a quotation.
                  </p>
                )}
              </div>

              <div className="flex justify-between pt-2">
                <Button type="button" variant="outline" onClick={() => setStep(3)}>
                  <ArrowLeft className="h-4 w-4" />
                  Edit Preferences
                </Button>
                <Button
                  type="button"
                  onClick={handleSubmitOrder}
                  disabled={submittingOrder}
                >
                  {submittingOrder && <Loader2 className="h-4 w-4 animate-spin" />}
                  {estimate?.payable
                    ? `Submit & Pay ${rupees(estimate.totalAmountPaise)}`
                    : 'Submit Order'}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}

export default function OrderWizardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
          Loading order wizard...
        </div>
      }
    >
      <OrderWizardInner />
    </Suspense>
  );
}
