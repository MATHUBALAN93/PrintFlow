'use client';

import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Save, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { AdminShell, type AdminProfile } from '@/components/admin/AdminShell';
import { apiRequest, ApiClientError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface PricingRuleRow {
  paperSizeCode: string;
  paperSizeLabel: string;
  printType: 'BLACK_AND_WHITE' | 'COLOUR';
  printSide: 'SINGLE_SIDED' | 'DOUBLE_SIDED';
  priceRupees: string;
  minPages: number;
  maxPages: string;
  isActive: boolean;
}

interface BindingOptionRow {
  code: string;
  label: string;
  priceRupees: string;
  isActive: boolean;
  sortOrder: number;
}

interface DiscountSlabRow {
  name: string;
  minTotalPages: number;
  maxTotalPages: string;
  discountPercent: string;
  requiresAdminApproval: boolean;
  isActive: boolean;
}

interface ShopSettingsForm {
  name: string;
  email: string;
  phone: string;
  address: string;
  businessHours: string;
  pickupInstructions: string;
  supportsMixedPrint: boolean;
  maxFileSizeMb: number;
  maxFilesPerOrder: number;
  completedRetentionHours: number;
  cancelledRetentionHours: number;
  defaultQuoteValidityHours: number;
}

interface PricingApiResponse {
  shop: ShopSettingsForm;
  pricingRules: Array<{
    paperSizeCode: string;
    paperSizeLabel: string;
    printType: 'BLACK_AND_WHITE' | 'COLOUR';
    printSide: 'SINGLE_SIDED' | 'DOUBLE_SIDED';
    pricePerPagePaise: number;
    minPages: number;
    maxPages: number | null;
    isActive: boolean;
  }>;
  bindingOptions: Array<{
    code: string;
    label: string;
    pricePerCopyPaise: number;
    isActive: boolean;
    sortOrder: number;
  }>;
  bulkDiscountSlabs: Array<{
    name: string;
    minTotalPages: number;
    maxTotalPages: number | null;
    discountPercent: number;
    requiresAdminApproval: boolean;
    isActive: boolean;
  }>;
}

function PricingEditor({ admin }: { admin: AdminProfile }) {
  const isOwner = admin.role === 'OWNER';

  const [loading, setLoading] = useState(true);
  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [rules, setRules] = useState<PricingRuleRow[]>([]);
  const [bindings, setBindings] = useState<BindingOptionRow[]>([]);
  const [slabs, setSlabs] = useState<DiscountSlabRow[]>([]);
  const [shop, setShop] = useState<ShopSettingsForm | null>(null);

  useEffect(() => {
    apiRequest<PricingApiResponse>('/admin/pricing')
      .then((data) => {
        setShop(data.shop);
        setRules(
          data.pricingRules.map((r) => ({
            paperSizeCode: r.paperSizeCode,
            paperSizeLabel: r.paperSizeLabel,
            printType: r.printType,
            printSide: r.printSide,
            priceRupees: (r.pricePerPagePaise / 100).toFixed(2),
            minPages: r.minPages,
            maxPages: r.maxPages !== null ? String(r.maxPages) : '',
            isActive: r.isActive,
          }))
        );
        setBindings(
          data.bindingOptions.map((b) => ({
            code: b.code,
            label: b.label,
            priceRupees: (b.pricePerCopyPaise / 100).toFixed(2),
            isActive: b.isActive,
            sortOrder: b.sortOrder,
          }))
        );
        setSlabs(
          data.bulkDiscountSlabs.map((s) => ({
            name: s.name,
            minTotalPages: s.minTotalPages,
            maxTotalPages: s.maxTotalPages !== null ? String(s.maxTotalPages) : '',
            discountPercent: String(s.discountPercent),
            requiresAdminApproval: s.requiresAdminApproval,
            isActive: s.isActive,
          }))
        );
        setLoading(false);
      })
      .catch((err) => {
        setNotice({
          type: 'error',
          text: err instanceof ApiClientError ? err.message : 'Failed to load pricing settings.',
        });
        setLoading(false);
      });
  }, []);

  async function saveRules() {
    setSavingSection('rules');
    setNotice(null);
    try {
      await apiRequest('/admin/pricing/rules', {
        method: 'PUT',
        body: JSON.stringify({
          rules: rules.map((r) => ({
            paperSizeCode: r.paperSizeCode,
            paperSizeLabel: r.paperSizeLabel,
            printType: r.printType,
            printSide: r.printSide,
            pricePerPagePaise: Math.round((Number(r.priceRupees) || 0) * 100),
            minPages: Number(r.minPages) || 1,
            maxPages: r.maxPages.trim() ? Number(r.maxPages) : null,
            isActive: r.isActive,
          })),
        }),
      });
      setNotice({ type: 'success', text: 'Print rate card saved successfully.' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to save print rates.',
      });
    } finally {
      setSavingSection(null);
    }
  }

  async function saveBindings() {
    setSavingSection('bindings');
    setNotice(null);
    try {
      await apiRequest('/admin/pricing/bindings', {
        method: 'PUT',
        body: JSON.stringify({
          options: bindings.map((b, idx) => ({
            code: b.code,
            label: b.label,
            pricePerCopyPaise: Math.round((Number(b.priceRupees) || 0) * 100),
            isActive: b.isActive,
            sortOrder: Number.isFinite(b.sortOrder) ? b.sortOrder : idx,
          })),
        }),
      });
      setNotice({ type: 'success', text: 'Binding options saved successfully.' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to save binding options.',
      });
    } finally {
      setSavingSection(null);
    }
  }

  async function saveSlabs() {
    setSavingSection('slabs');
    setNotice(null);
    try {
      await apiRequest('/admin/pricing/discounts', {
        method: 'PUT',
        body: JSON.stringify({
          slabs: slabs.map((s) => ({
            name: s.name,
            minTotalPages: Number(s.minTotalPages) || 1,
            maxTotalPages: s.maxTotalPages.trim() ? Number(s.maxTotalPages) : null,
            discountPercent: Number(s.discountPercent) || 0,
            requiresAdminApproval: s.requiresAdminApproval,
            isActive: s.isActive,
          })),
        }),
      });
      setNotice({ type: 'success', text: 'Bulk discount slabs saved successfully.' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to save discount slabs.',
      });
    } finally {
      setSavingSection(null);
    }
  }

  async function saveShopSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!shop) return;
    setSavingSection('shop');
    setNotice(null);
    try {
      await apiRequest('/admin/shop/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          ...shop,
          maxFileSizeMb: Number(shop.maxFileSizeMb),
          maxFilesPerOrder: Number(shop.maxFilesPerOrder),
          completedRetentionHours: Number(shop.completedRetentionHours),
          cancelledRetentionHours: Number(shop.cancelledRetentionHours),
          defaultQuoteValidityHours: Number(shop.defaultQuoteValidityHours),
        }),
      });
      setNotice({ type: 'success', text: 'Shop profile & retention settings updated.' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to update shop settings.',
      });
    } finally {
      setSavingSection(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-12">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        Loading pricing configuration...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Pricing &amp; Shop Settings</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Configure per-page printing rates, binding charges, bulk discount slabs, and
            48-hour file retention policy.
          </p>
        </div>
        {!isOwner && <Badge variant="warning">Read-only (Owner role required to edit)</Badge>}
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
          {notice.text}
        </div>
      )}

      {/* 1. Printing Rate Rules */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>Per-Page Printing Rates</CardTitle>
            <CardDescription>
              Used by the quotation engine to calculate suggested prices. Future rate changes
              never alter already-issued quotations.
            </CardDescription>
          </div>
          {isOwner && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setRules((prev) => [
                  ...prev,
                  {
                    paperSizeCode: 'A4',
                    paperSizeLabel: 'A4',
                    printType: 'BLACK_AND_WHITE',
                    printSide: 'SINGLE_SIDED',
                    priceRupees: '0.00',
                    minPages: 1,
                    maxPages: '',
                    isActive: true,
                  },
                ])
              }
            >
              <Plus className="h-4 w-4" />
              Add Rate Rule
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {rules.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No printing rates configured yet. Add your shop&apos;s rate card below.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-3">Paper Code</th>
                    <th className="py-2 pr-3">Label</th>
                    <th className="py-2 pr-3">Print Type</th>
                    <th className="py-2 pr-3">Print Side</th>
                    <th className="py-2 pr-3">Price / Page (₹)</th>
                    <th className="py-2 pr-3">Min Pages</th>
                    <th className="py-2 pr-3">Max Pages</th>
                    <th className="py-2 pr-3">Active</th>
                    {isOwner && <th className="py-2" />}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rules.map((row, idx) => (
                    <tr key={idx}>
                      <td className="py-2 pr-2">
                        <Input
                          disabled={!isOwner}
                          value={row.paperSizeCode}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, paperSizeCode: e.target.value } : item
                              )
                            )
                          }
                          className="w-24"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <Input
                          disabled={!isOwner}
                          value={row.paperSizeLabel}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, paperSizeLabel: e.target.value } : item
                              )
                            )
                          }
                          className="w-28"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <select
                          disabled={!isOwner}
                          value={row.printType}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      printType: e.target.value as 'BLACK_AND_WHITE' | 'COLOUR',
                                    }
                                  : item
                              )
                            )
                          }
                          className="h-10 rounded-md border border-input bg-card px-2 text-sm"
                        >
                          <option value="BLACK_AND_WHITE">Black &amp; White</option>
                          <option value="COLOUR">Colour</option>
                        </select>
                      </td>
                      <td className="py-2 pr-2">
                        <select
                          disabled={!isOwner}
                          value={row.printSide}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      printSide: e.target.value as 'SINGLE_SIDED' | 'DOUBLE_SIDED',
                                    }
                                  : item
                              )
                            )
                          }
                          className="h-10 rounded-md border border-input bg-card px-2 text-sm"
                        >
                          <option value="SINGLE_SIDED">Single-Sided</option>
                          <option value="DOUBLE_SIDED">Double-Sided</option>
                        </select>
                      </td>
                      <td className="py-2 pr-2">
                        <Input
                          disabled={!isOwner}
                          type="number"
                          step="0.01"
                          min="0"
                          value={row.priceRupees}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, priceRupees: e.target.value } : item
                              )
                            )
                          }
                          className="w-24"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <Input
                          disabled={!isOwner}
                          type="number"
                          min="1"
                          value={row.minPages}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, minPages: Number(e.target.value) || 1 }
                                  : item
                              )
                            )
                          }
                          className="w-20"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <Input
                          disabled={!isOwner}
                          type="number"
                          min="1"
                          placeholder="∞"
                          value={row.maxPages}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, maxPages: e.target.value } : item
                              )
                            )
                          }
                          className="w-20"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          disabled={!isOwner}
                          type="checkbox"
                          checked={row.isActive}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, isActive: e.target.checked } : item
                              )
                            )
                          }
                        />
                      </td>
                      {isOwner && (
                        <td className="py-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setRules((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {isOwner && rules.length > 0 && (
            <div className="flex justify-end">
              <Button
                type="button"
                onClick={saveRules}
                disabled={savingSection === 'rules'}
              >
                {savingSection === 'rules' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Print Rates
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 2. Binding Options */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>Binding Charges</CardTitle>
            <CardDescription>Per-copy charges for spiral or custom binding.</CardDescription>
          </div>
          {isOwner && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setBindings((prev) => [
                  ...prev,
                  {
                    code: 'SPIRAL',
                    label: 'Spiral Binding',
                    priceRupees: '0.00',
                    isActive: true,
                    sortOrder: prev.length,
                  },
                ])
              }
            >
              <Plus className="h-4 w-4" />
              Add Binding
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-3">Code</th>
                  <th className="py-2 pr-3">Display Label</th>
                  <th className="py-2 pr-3">Price / Copy (₹)</th>
                  <th className="py-2 pr-3">Order</th>
                  <th className="py-2 pr-3">Active</th>
                  {isOwner && <th className="py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y">
                {bindings.map((row, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-2">
                      <Input
                        disabled={!isOwner}
                        value={row.code}
                        onChange={(e) =>
                          setBindings((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, code: e.target.value } : item
                            )
                          )
                        }
                        className="w-28"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <Input
                        disabled={!isOwner}
                        value={row.label}
                        onChange={(e) =>
                          setBindings((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, label: e.target.value } : item
                            )
                          )
                        }
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <Input
                        disabled={!isOwner}
                        type="number"
                        step="0.01"
                        min="0"
                        value={row.priceRupees}
                        onChange={(e) =>
                          setBindings((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, priceRupees: e.target.value } : item
                            )
                          )
                        }
                        className="w-28"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <Input
                        disabled={!isOwner}
                        type="number"
                        min="0"
                        value={row.sortOrder}
                        onChange={(e) =>
                          setBindings((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, sortOrder: Number(e.target.value) || 0 }
                                : item
                            )
                          )
                        }
                        className="w-20"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        disabled={!isOwner}
                        type="checkbox"
                        checked={row.isActive}
                        onChange={(e) =>
                          setBindings((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, isActive: e.target.checked } : item
                            )
                          )
                        }
                      />
                    </td>
                    {isOwner && (
                      <td className="py-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setBindings((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {isOwner && bindings.length > 0 && (
            <div className="flex justify-end">
              <Button
                type="button"
                onClick={saveBindings}
                disabled={savingSection === 'bindings'}
              >
                {savingSection === 'bindings' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Binding Options
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3. Bulk Discount Slabs */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>Bulk Discount Slabs</CardTitle>
            <CardDescription>
              Suggested bulk discounts (e.g., standard 1–100 pages, configurable discounts
              above 100 pages subject to admin approval).
            </CardDescription>
          </div>
          {isOwner && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setSlabs((prev) => [
                  ...prev,
                  {
                    name: 'Bulk 101+ Pages',
                    minTotalPages: 101,
                    maxTotalPages: '',
                    discountPercent: '0',
                    requiresAdminApproval: true,
                    isActive: true,
                  },
                ])
              }
            >
              <Plus className="h-4 w-4" />
              Add Discount Slab
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {slabs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No bulk discount slabs configured.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-3">Slab Name</th>
                    <th className="py-2 pr-3">Min Pages</th>
                    <th className="py-2 pr-3">Max Pages</th>
                    <th className="py-2 pr-3">Discount %</th>
                    <th className="py-2 pr-3">Needs Approval</th>
                    <th className="py-2 pr-3">Active</th>
                    {isOwner && <th className="py-2" />}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {slabs.map((row, idx) => (
                    <tr key={idx}>
                      <td className="py-2 pr-2">
                        <Input
                          disabled={!isOwner}
                          value={row.name}
                          onChange={(e) =>
                            setSlabs((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, name: e.target.value } : item
                              )
                            )
                          }
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <Input
                          disabled={!isOwner}
                          type="number"
                          min="1"
                          value={row.minTotalPages}
                          onChange={(e) =>
                            setSlabs((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, minTotalPages: Number(e.target.value) || 1 }
                                  : item
                              )
                            )
                          }
                          className="w-24"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <Input
                          disabled={!isOwner}
                          type="number"
                          min="1"
                          placeholder="∞"
                          value={row.maxTotalPages}
                          onChange={(e) =>
                            setSlabs((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, maxTotalPages: e.target.value } : item
                              )
                            )
                          }
                          className="w-24"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <Input
                          disabled={!isOwner}
                          type="number"
                          step="0.5"
                          min="0"
                          max="100"
                          value={row.discountPercent}
                          onChange={(e) =>
                            setSlabs((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, discountPercent: e.target.value } : item
                              )
                            )
                          }
                          className="w-24"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          disabled={!isOwner}
                          type="checkbox"
                          checked={row.requiresAdminApproval}
                          onChange={(e) =>
                            setSlabs((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, requiresAdminApproval: e.target.checked }
                                  : item
                              )
                            )
                          }
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          disabled={!isOwner}
                          type="checkbox"
                          checked={row.isActive}
                          onChange={(e) =>
                            setSlabs((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, isActive: e.target.checked } : item
                              )
                            )
                          }
                        />
                      </td>
                      {isOwner && (
                        <td className="py-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setSlabs((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {isOwner && (
            <div className="flex justify-end">
              <Button
                type="button"
                onClick={saveSlabs}
                disabled={savingSection === 'slabs'}
              >
                {savingSection === 'slabs' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Discount Slabs
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 4. Shop Profile & Retention Settings */}
      {shop && (
        <Card>
          <CardHeader>
            <CardTitle>Shop Details &amp; Retention Policy</CardTitle>
            <CardDescription>
              Customer-facing pickup details, upload limits, and automatic file erasure hours
              (default: 48 hours).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveShopSettings} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Shop Name</Label>
                <Input
                  disabled={!isOwner}
                  value={shop.name}
                  onChange={(e) => setShop({ ...shop, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Support Email</Label>
                <Input
                  disabled={!isOwner}
                  type="email"
                  value={shop.email}
                  onChange={(e) => setShop({ ...shop, email: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Phone Number</Label>
                <Input
                  disabled={!isOwner}
                  value={shop.phone}
                  onChange={(e) => setShop({ ...shop, phone: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Business Hours</Label>
                <Input
                  disabled={!isOwner}
                  value={shop.businessHours}
                  onChange={(e) => setShop({ ...shop, businessHours: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Shop Address</Label>
                <Input
                  disabled={!isOwner}
                  value={shop.address}
                  onChange={(e) => setShop({ ...shop, address: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Pickup Instructions</Label>
                <Input
                  disabled={!isOwner}
                  value={shop.pickupInstructions}
                  onChange={(e) => setShop({ ...shop, pickupInstructions: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Max File Size (MB)</Label>
                <Input
                  disabled={!isOwner}
                  type="number"
                  min="1"
                  max="500"
                  value={shop.maxFileSizeMb}
                  onChange={(e) =>
                    setShop({ ...shop, maxFileSizeMb: Number(e.target.value) || 50 })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Max PDFs Per Order</Label>
                <Input
                  disabled={!isOwner}
                  type="number"
                  min="1"
                  max="50"
                  value={shop.maxFilesPerOrder}
                  onChange={(e) =>
                    setShop({ ...shop, maxFilesPerOrder: Number(e.target.value) || 10 })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Completed Order File Erasure (Hours)</Label>
                <Input
                  disabled={!isOwner}
                  type="number"
                  min="1"
                  max="720"
                  value={shop.completedRetentionHours}
                  onChange={(e) =>
                    setShop({
                      ...shop,
                      completedRetentionHours: Number(e.target.value) || 48,
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Cancelled Order File Erasure (Hours)</Label>
                <Input
                  disabled={!isOwner}
                  type="number"
                  min="1"
                  max="720"
                  value={shop.cancelledRetentionHours}
                  onChange={(e) =>
                    setShop({
                      ...shop,
                      cancelledRetentionHours: Number(e.target.value) || 48,
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Default Quotation Validity (Hours)</Label>
                <Input
                  disabled={!isOwner}
                  type="number"
                  min="1"
                  max="720"
                  value={shop.defaultQuoteValidityHours}
                  onChange={(e) =>
                    setShop({
                      ...shop,
                      defaultQuoteValidityHours: Number(e.target.value) || 72,
                    })
                  }
                />
              </div>
              <div className="flex items-center gap-2 pt-6">
                <input
                  id="supportsMixedPrint"
                  disabled={!isOwner}
                  type="checkbox"
                  checked={shop.supportsMixedPrint}
                  onChange={(e) =>
                    setShop({ ...shop, supportsMixedPrint: e.target.checked })
                  }
                />
                <Label htmlFor="supportsMixedPrint">
                  Allow Mixed Colour &amp; B&amp;W Print Option
                </Label>
              </div>

              {isOwner && (
                <div className="sm:col-span-2 flex justify-end pt-2">
                  <Button type="submit" disabled={savingSection === 'shop'}>
                    {savingSection === 'shop' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Save Shop Settings
                  </Button>
                </div>
              )}
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function AdminPricingPage() {
  return <AdminShell>{(admin) => <PricingEditor admin={admin} />}</AdminShell>;
}
