# PrintFlow — Product & System Requirements (`REQUIREMENTS.md`)

## 1. Purpose & Business Context

PrintFlow is a production-oriented **Online Printing Order Management System** built for a local stationery and printing shop. Customers often bring or send 100–500+ page documents, causing walk-in queues, forgotten pre-booked orders, accidental printing of unpaid jobs, uncollected printouts, manual Excel tracking overhead, and frequent status inquiries.

PrintFlow solves this by letting customers upload PDF documents online, configure per-document printing preferences, receive an admin-verified quotation, pay online via Razorpay, and track progress via a secure tokenized link—while giving the shop owner a simple, centralized Admin Dashboard.

**Multi-Tenancy Readiness:** V1 serves a single shop, but all core domain entities are scoped by `shopId` (`Shop` entity) so the system can evolve into a multi-tenant SaaS platform without breaking schema rewrites.

---

## 2. User Roles

| Role | Access Level | Authentication |
| :--- | :--- | :--- |
| **Customer** | Public portal: submit orders, upload PDFs, pay via Razorpay, track order via secret token | No account required; order tracking protected by 256-bit `trackingToken` |
| **Shop Admin (`OWNER` / `STAFF`)** | Admin Dashboard: manage orders, review PDFs, issue/revise quotations, configure pricing, export Excel, manage retention | Email + password (`bcrypt`), HTTP-only session/JWT cookie + RBAC middleware |

---

## 3. Functional Requirements

### 3.1 Customer Portal
1. **Landing Page (`/`)**
   - Shop branding/logo, navigation (Home, Printing Services, How It Works, Contact, Track Order, Start Printing CTA).
   - Clear value proposition (no waiting, upload anywhere, online quotation & payment, collect when ready).
2. **Order Creation Wizard (`/order`)**
   - **Step 1 — Customer Details:** Full name, email address, phone number (all validated with Zod + React Hook Form).
   - **Step 2 — Document Upload:**
     - Multiple PDFs per order.
     - Validate file extension, MIME type (`application/pdf`), and actual PDF magic bytes (`%PDF-`) + structural parseability (reject corrupted/encrypted/non-PDF files).
     - Enforce configurable max file size and max files per order.
     - Show upload progress, filenames, extracted page counts, and allow removal before submission.
   - **Step 3 — Per-Document Printing Preferences:**
     - Print side: `SINGLE_SIDED`, `DOUBLE_SIDED`.
     - Print type: `BLACK_AND_WHITE`, `COLOUR`, `MIXED` (only if enabled in shop config; when `MIXED`, customer specifies colour page ranges or review note).
     - Paper size: `A4`, `A3`, `LEGAL` (and configurable shop paper sizes).
     - Number of copies (`>= 1`, bounded).
     - Page selection: `ALL` or `CUSTOM` ranges (e.g., `1-20`, `1-10, 20-30, 45-50`), validated strictly against `1..actualPageCount` with overlap/format checks.
     - Binding: `NONE`, `SPIRAL`, or other shop-configured binding options.
     - No hardcoded final prices shown to customer.
   - **Step 4 — Order Review & Submission:**
     - Summary of customer details, each document, page counts, selected ranges, preferences, copies, and estimated total printed page count.
     - Clear notice that the final quotation will be confirmed by the shop.
     - Upon submit: generate unique `orderNumber` + `trackingToken`, persist order & document records, trigger Order Received email via Resend, and display confirmation page with tracking link.
3. **Order Tracking (`/track/[token]`)**
   - Strictly scoped to the order matching `trackingToken` (returns 404 otherwise; never exposes other customers' orders).
   - Shows: Order ID, customer summary, current order status, payment status, active quotation breakdown & amount (if issued), Razorpay Pay Now button (when `QUOTATION_SENT` and payment eligible), status timeline, and pickup instructions.

### 3.2 Admin Dashboard (`/admin`)
1. **Dashboard Overview:**
   - Summary cards: Total Orders Today, New Requests (`NEW`), Quotations Pending (`UNDER_REVIEW`), Payments Pending (`QUOTATION_SENT` + unpaid), Paid Orders (`CONFIRMED`), Processing (`PROCESSING`), Ready for Pickup (`READY_FOR_PICKUP`), Completed (`COMPLETED`).
   - Recent orders table with quick navigation.
2. **Order Management:**
   - List/search by `orderNumber`, customer name, phone number.
   - Filter by date range, payment status, order status.
   - Order Detail view: customer info, document list with page counts & preferences, short-lived signed download/preview URLs for each PDF, complete status & payment history, audit trail.
   - Status transitions with validation and mandatory cancellation reason when cancelling.
   - Unpaid orders blocked from entering `PROCESSING` unless an explicit, audited admin override is recorded.
3. **Quotation Management:**
   - Review documents, extracted page counts, and printing preferences.
   - Engine computes a **suggested quotation** using current DB `PricingRule`s (or returns unconfigured notice if owner has not yet entered rates).
   - Admin can manually adjust line items, apply approved bulk discounts, add binding/extra charges, add customer-visible notes, preview, and send quotation.
   - **Immutability & Versioning:** Every sent quotation creates a new `Quotation` version (`v1`, `v2`, ...) with a frozen `pricingSnapshot` JSON. Superseding marks the old version `SUPERSEDED` while preserving full history.
4. **Pricing Settings:**
   - Configurable rates stored in PostgreSQL (never hardcoded in app code):
     - B&W single-sided & double-sided rates
     - Colour single-sided & double-sided rates
     - Paper-size pricing / multipliers
     - Binding charges
     - Bulk discount slabs (e.g., 1–100 standard, >100 configurable slabs, subject to admin approval)
     - Min/max page thresholds and mixed-print toggle
5. **Excel Reports:**
   - Export filtered orders (date range, order status, payment status) directly from PostgreSQL using `ExcelJS` (`.xlsx`).
   - Required columns: Order ID, Customer Name, Email, Phone Number, Document Names, Page Count, Total Copies, Quotation Amount, Payment Status, Printing Status, Order Creation Date, Completion Date.

### 3.3 Payments (Razorpay)
- Server-side Razorpay Order creation (`amount` in paise from active `SENT` quotation).
- Signature verification (`HMAC-SHA256` of `razorpay_order_id|razorpay_payment_id`).
- Webhook endpoint (`POST /api/v1/webhooks/razorpay`) with raw-body `X-Razorpay-Signature` verification and idempotency key deduplication.
- Never trust frontend redirects or screenshots.
- Prevent payment against `EXPIRED` or `SUPERSEDED` quotations or `CANCELLED` orders; verify `paidAmount === quotation.totalAmountPaise`.
- Record complete `Payment` and `PaymentEvent` history.

### 3.4 Email Notifications (Resend)
- 8 transactional HTML templates:
  1. Order Received
  2. Quotation Generated (with tracking & payment link)
  3. Payment Received
  4. Order Accepted / Under Process
  5. Printing Started
  6. Order Ready for Pickup (`"Your print order is ready! You can collect your documents from our shop during business hours."`)
  7. Order Cancelled (with reason)
  8. Refund Information
- Every email creates a `NotificationLog` record (`PENDING`, `SENT`, `FAILED`) with provider message ID & retry capability from Admin UI without affecting payment or order state.

### 3.5 Document Retention & Security
- Private Supabase Storage bucket (`printflow-documents`); zero public URLs.
- Short-lived signed URLs (e.g., 5–15 minutes) generated only for authenticated admins.
- Automated retention policy (configurable per shop, default **48 hours** after `COMPLETED` or `CANCELLED`, plus abandoned draft cleanup).
- Never delete documents if order is active (`NEW`, `UNDER_REVIEW`, `QUOTATION_SENT`, `CONFIRMED`, `PROCESSING`, `READY_FOR_PICKUP`), has `retainIndefinitely = true` (admin hold), or has an active payment/refund dispute (`REFUND_PENDING`).
- Log every deletion in `DocumentRetentionLog` / `AuditLog`.

---

## 4. Non-Functional Requirements & Identified Risks

### 4.1 Identified Specification Gaps & Decisions Required
| # | Gap / Ambiguity | Proposed V1 Decision | Owner Input Needed? |
| :--- | :--- | :--- | :--- |
| 1 | **Mixed Colour & B&W page counting** | When `printType = MIXED`, allow customer to enter `colourPageRanges` (optional) + notes; pricing engine splits colour vs B&W pages if ranges provided, otherwise flags for admin manual review. | Confirm if customer enters colour page ranges or admin reviews manually. |
| 2 | **Initial pricing values** | No prices hardcoded in app logic. Admin configures rates in `/admin/pricing` (or private seed script). Unconfigured rules disable auto-suggestion and prompt manual admin entry. | Shop owner to supply actual rate card before Go-Live. |
| **Initial defaults confirmed** | `50 MB` max file size, `72h` quote validity, `48h` post-completion/cancellation file erasure, `colourPageRanges` supported for Mixed print. | Owner to supply real rate card & shop details before Go-Live. |
| 4 | **Password-protected / scanned PDFs** | Reject encrypted/password-protected PDFs at upload with clear instructions to unlock before uploading. | Confirm acceptable UX. |
| 5 | **Max file size & files per order** | Configurable via env/shop settings (suggested defaults: `50 MB` per PDF, `10` PDFs per order). | Confirm expected max PDF size for 500+ page docs. |
| 6 | **Shop contact details & pickup hours** | Stored in `Shop` settings table (address, phone, business hours, pickup instructions) and rendered in landing page, tracking page, and emails. | Supply real shop details before Go-Live. |

### 4.2 Technical Risks & Mitigations
1. **Large PDF uploads causing backend OOM/timeouts:** Use direct signed upload to a quarantine prefix in Supabase Storage, followed by server-side magic-byte + PDF structure validation and page-count extraction, with cleanup of orphaned drafts.
2. **Cross-domain cookie blocking (Vercel frontend + Render/Railway backend):** Use a custom domain with subdomains (`app.` and `api.`) or Next.js server-side API proxy for admin auth cookies so `HttpOnly` cookies remain first-party/same-site.
3. **Payment race condition (Customer pays old quote while Admin sends v2):** Wrap payment verification and webhook confirmation in a PostgreSQL transaction checking `Quotation.status === 'SENT'` and exact amount match; route mismatched/superseded payments to `REFUND_PENDING` for admin handling rather than confirming printing.
4. **Render/Railway free-tier sleep missing cron jobs:** Expose retention cleanup as both an in-process scheduler and a `CRON_SECRET`-protected HTTP endpoint for external cron triggers.
5. **Floating-point rounding in currency:** Store all prices and totals as integer **paise** (`INR * 100`).
