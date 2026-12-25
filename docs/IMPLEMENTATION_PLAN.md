# PrintFlow — Phased Implementation Plan (`IMPLEMENTATION_PLAN.md`)

Development follows an incremental, verified phase-by-phase approach. Each phase concludes with runnable verification, tests, and user sign-off before advancing.

---

## Phase 0: Planning & Architecture Approval (Completed)
- Workspace inspection & gap/risk analysis.
- Initial documentation: `REQUIREMENTS.md`, `ARCHITECTURE.md`, `DATABASE_DESIGN.md`, `API_DOCUMENTATION.md`, `IMPLEMENTATION_PLAN.md`, `README.md`.

## Phase 1–8 Status: Implemented & Verified
- All V1 phases (Scaffolding, Admin Auth & Pricing, Secure PDF Upload & Customer Orders, Admin Order Management & Versioned Quotations, Razorpay Payments & Webhooks, Resend Transactional Emails, ExcelJS Reports & 48-Hour Retention Engine, Playwright E2E & Postman Collection) are implemented and verified.

## Phase 1: Project Scaffolding, Database & Core Infrastructure
- Initialize `server/` (Express + TypeScript + Zod + Prisma + Vitest) and `client/` (Next.js App Router + TypeScript + Tailwind + shadcn/ui + Lucide).
- Configure `.env.example` files for both apps.
- Author `prisma/schema.prisma`, run initial migration on Supabase PostgreSQL, and create minimal non-production bootstrap seed (default shop + initial owner admin via env vars).
- Implement `/api/v1/health`, global error handler, Zod validation middleware, CORS, Helmet, and rate limiting.
- **Verification:** Both `client` and `server` boot cleanly; `/health` confirms DB connectivity; Git commit.

## Phase 2: Admin Authentication & Pricing Configuration
- Implement `AdminUser` & `AdminSession` authentication (`bcrypt`, `HttpOnly` cookie, `authenticateAdmin`, `requireRole`).
- Build Admin Login UI (`/admin/login`) and protected Admin Shell layout.
- Implement Pricing Settings backend & `/admin/pricing` UI (paper sizes, B&W/Colour single/double-sided rules, binding options, bulk discount slabs, shop settings) with zero hardcoded fallback prices.
- Implement pure `pricingEngine.ts` + Vitest unit tests (standard rates, bulk discount slabs, unconfigured-rule handling).
- **Verification:** Admin login/logout/RBAC tests pass; pricing rules persist in PostgreSQL.

## Phase 3: Secure PDF Upload Pipeline & Customer Order Flow
- Integrate Supabase Private Storage client (`@supabase/supabase-js` service role on backend only).
- Implement signed upload URL generation, server-side PDF magic-byte + structure validation, `actualPageCount` extraction, draft cleanup, and page-range parser/validator.
- Build Customer Portal: Landing Page (`/`), Multi-step Order Wizard (`/order`: Details -> Multi-PDF Upload & Preferences -> Review & Submit), and Confirmation screen.
- Implement `POST /api/v1/orders` and secure tokenized tracking (`GET /api/v1/track/:token` + `/track/[token]` UI).
- **Verification:** Vitest tests for multi-PDF, invalid file rejection, page count extraction, page range validation, tracking token isolation; manual E2E upload test.

## Phase 4: Admin Order Management & Versioned Quotations
- Build Admin Dashboard summary cards & recent orders table (`/admin`).
- Build Order Management list (search by Order ID/name/phone; filter by date, order status, payment status) and Order Detail view (`/admin/orders/[id]`).
- Implement short-lived signed URL generation for PDF download/preview + Audit logging.
- Implement Suggested Quotation engine + Manual Quotation Builder with immutable versioning (`v1`, `v2`, `pricingSnapshot`), cancellation with reason, and status transition guards (including unpaid-order queue protection).
- **Verification:** Vitest tests for quotation versioning, snapshot immutability, status transitions, and unauthorized admin access.

## Phase 5: Razorpay Payment Integration & Webhooks
- Implement `POST /api/v1/payments/create-order` (server-side Razorpay order in paise).
- Implement `POST /api/v1/payments/verify` (HMAC-SHA256 verification inside atomic DB transaction).
- Implement `POST /api/v1/webhooks/razorpay` (raw body signature verification, `gatewayEventId` deduplication, superseded/expired quote protection, failed/refund event handling).
- Integrate Razorpay Checkout UI on `/track/[token]` with real-time payment state display.
- **Verification:** Razorpay Test Mode verification, Vitest tests for signature verification, duplicate webhooks, failed payments, and stale quote rejection; Postman collection run.

## Phase 6: Resend Transactional Emails & Notification Logs
- Build responsive HTML templates for all 8 required email events.
- Implement `notificationService` with `NotificationLog` persistence and Admin retry endpoint (`POST /api/v1/admin/notifications/:id/retry`).
- Wire emails cleanly to order creation, quotation sent, payment verified, order accepted/printing/ready/cancelled, and refund updates.
- **Verification:** Test email dispatch via Resend test mode; Vitest tests for log persistence & safe retry without side effects.

## Phase 7: ExcelJS Reports & Document Retention Engine
- Implement `GET /api/v1/admin/reports/orders.xlsx` with ExcelJS streaming and date/status filters + Admin export UI.
- Implement configurable `retentionService` (48-hour default for completed/cancelled orders and drafts, strict guards for active/disputed/retained orders, `DocumentRetentionLog` entries) + `/api/v1/internal/jobs/retention` cron endpoint + Admin retain toggle.
- **Verification:** Vitest tests for Excel column accuracy and retention guardrails.

## Phase 8: End-to-End QA, Security Hardening & Deployment Readiness
- Playwright E2E suite covering core customer + admin + tracking journeys.
- Postman collection finalized and documented in `docs/`.
- Security audit (rate limits, headers, secret hygiene, RBAC, CORS, log scrubbing).
- Final `README.md` deployment runbooks for Vercel, Render/Railway, and Supabase.
