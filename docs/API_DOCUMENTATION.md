# PrintFlow — REST API Documentation (`API_DOCUMENTATION.md`)

Base URL: `/api/v1`
Content-Type: `application/json` (except webhooks requiring raw body verification).

Standard Response Envelope:
```json
// Success
{ "success": true, "data": { ... }, "meta": { ... } }

// Error
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }
```

---

## 1. Health & Shop Config (Public)

- `GET /health` — Service & database connectivity health check.
- `GET /shop/config` — Public shop details (name, contact info, business hours, supported paper sizes, binding options, `supportsMixedPrint`, `maxFileSizeMb`). Never exposes admin secrets.

---

## 2. Customer Document Upload & Order Endpoints (Public, Rate-Limited)

### 2.1 Upload Flow
- `POST /uploads/session` — Issues an anonymous signed `draftSessionToken` used to bind uploaded PDFs prior to order submission.
- `POST /uploads/signed-url` — Body: `{ draftSessionToken, fileName, fileSizeBytes, mimeType }`. Validates limits and returns a short-lived Supabase signed upload URL + `storagePath` in `quarantine/`.
- `POST /uploads/finalize` — Body: `{ draftSessionToken, storagePath, originalFileName }`. Downloads/inspects object from Supabase Storage, checks `%PDF-` magic bytes & PDF structure, extracts `actualPageCount`, rejects encrypted/corrupted PDFs, promotes to `drafts/`, and returns `{ documentId, originalFileName, fileSizeBytes, actualPageCount }`.
- `DELETE /uploads/:documentId` — Removes a draft PDF from Supabase Storage & DB prior to order submission (scoped to `draftSessionToken`).

### 2.2 Orders & Tracking
- `POST /orders` — Body: `{ draftSessionToken, customer: { fullName, email, phone }, customerNotes?, sourceChannel?, documents: [...] }`. Validates page ranges against `actualPageCount`, links documents atomically, generates `orderNumber` + 256-bit `trackingToken`, sets `orderStatus = NEW`, triggers `ORDER_RECEIVED` email, and returns `{ orderNumber, trackingToken, trackingUrl }`.
- `GET /track/:token` — Returns sanitized order view for that exact `trackingToken`: `orderNumber`, customer summary, `orderStatus`, `paymentStatus`, documents metadata, active `SENT` quotation breakdown (if any), status timeline, pickup instructions, and payment eligibility flag.

---

## 3. Payment Endpoints (Razorpay)

- `POST /payments/create-order` — Body: `{ trackingToken, quotationId }`. Verifies order is `QUOTATION_SENT`, `quotationId` matches active `SENT` quote and `validUntil > now()`, creates Razorpay Order (`amount` in paise), saves `Payment` (`PENDING`), and returns `{ razorpayKeyId, gatewayOrderId, amountPaise, currency, orderNumber, customer }`.
- `POST /payments/verify` — Body: `{ trackingToken, razorpayOrderId, razorpayPaymentId, razorpaySignature }`. Verifies HMAC-SHA256 signature server-side. If valid and matching active quote & amount, marks `Payment = PAID`, `Quotation = ACCEPTED`, `Order = CONFIRMED`, logs history, and dispatches `PAYMENT_RECEIVED` email.
- `POST /webhooks/razorpay` — Verifies `X-Razorpay-Signature` against `RAZORPAY_WEBHOOK_SECRET` using raw request body. Deduplicates via `event.id` in `payment_events`. Handles `payment.captured`, `payment.failed`, `refund.processed`, and guards against superseded/expired/cancelled quotations.

---

## 4. Admin Authentication (`/admin/auth`)

- `POST /admin/auth/login` — Email + password; sets `HttpOnly` session cookie.
- `POST /admin/auth/logout` — Revokes current session & clears cookie.
- `GET /admin/auth/me` — Returns current authenticated admin profile & shop info.

---

## 5. Admin Dashboard & Order Management (`/admin/...`, Auth Required)

### 5.1 Dashboard & Orders
- `GET /admin/dashboard/summary` — Returns card counts (`totalToday`, `newCount`, `quotationsPending`, `paymentsPending`, `paidCount`, `processingCount`, `readyForPickupCount`, `completedCount`) + recent orders.
- `GET /admin/orders` — Query params: `search`, `orderStatus`, `paymentStatus`, `fromDate`, `toDate`, `page`, `limit`.
- `GET /admin/orders/:id` — Full order details, documents, quotation versions, payment history, status history, notification logs, audit logs.
- `PATCH /admin/orders/:id/status` — Body: `{ targetStatus, reason?, allowUnpaidOverride?, unpaidOverrideReason? }`. Enforces valid state transitions, blocks unpaid orders from `PROCESSING` unless audited override is supplied, requires `reason` for `CANCELLED`, and triggers appropriate email notification.
- `GET /admin/orders/:id/documents/:docId/signed-url` — Generates short-lived (10-minute) signed download URL from private Supabase bucket and records access in `AuditLog`.
- `PATCH /admin/orders/:id/documents/:docId/retention` — Body: `{ retainIndefinitely: boolean }`.

### 5.2 Quotations
- `POST /admin/orders/:id/quotations/suggest` — Runs `pricingEngine` on the order's documents + active DB pricing rules; returns suggested line items, discount slab, and total (or missing-rule flags).
- `POST /admin/orders/:id/quotations` — Body: `{ lineItems, discountPaise, extraChargesPaise, adminAdjustmentNote?, validHours?, sendImmediately }`. Creates a new immutable `Quotation` version (`v1`, `v2`, ...), freezes `pricingSnapshot`, marks prior `SENT` quote as `SUPERSEDED`, optionally transitions order to `QUOTATION_SENT` and sends `QUOTATION_GENERATED` email.

### 5.3 Pricing Settings (`OWNER` role)
- `GET /admin/pricing` — Lists all pricing rules, binding options, bulk discount slabs, and shop printing settings.
- `PUT /admin/pricing/rules` — Upserts B&W/Colour single/double-sided paper-size rules.
- `PUT /admin/pricing/bindings` — Upserts binding options & prices.
- `PUT /admin/pricing/discounts` — Upserts bulk discount slabs.
- `PATCH /admin/shop/settings` — Updates shop contact info, pickup hours, retention hours (`48` default), max file size, and `supportsMixedPrint`.

### 5.4 Notifications, Reports & Retention
- `POST /admin/notifications/:id/retry` — Retries a `FAILED` email via Resend without altering order or payment state.
- `GET /admin/reports/orders.xlsx` — Query params: `fromDate`, `toDate`, `orderStatus`, `paymentStatus`. Streams generated ExcelJS `.xlsx` workbook from PostgreSQL data.
- `POST /admin/retention/run` (or `POST /api/v1/internal/jobs/retention` with `X-Cron-Secret`) — Executes eligible document cleanup and logs actions.
