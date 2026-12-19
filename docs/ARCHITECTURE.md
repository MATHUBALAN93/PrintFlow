# PrintFlow — System Architecture (`ARCHITECTURE.md`)

## 1. High-Level Architecture

PrintFlow uses a decoupled monorepo with a **Next.js (App Router)** frontend and a **Node.js + Express + TypeScript** backend, backed by **Supabase (PostgreSQL + Private Storage)**, **Razorpay**, and **Resend**.

```
+-------------------------------------------------------------------+
|                        Client Tier (Vercel)                       |
|  Next.js App Router + React + TypeScript + Tailwind + shadcn/ui   |
|  - Public Customer Portal (/, /order, /track/[token])             |
|  - Protected Admin Dashboard (/admin/*)                           |
+---------------------------------+---------------------------------+
                                  | HTTPS REST JSON + Signed Upload
                                  v
+-------------------------------------------------------------------+
|                   API Tier (Render / Railway)                     |
|            Node.js + Express + TypeScript + Zod + Prisma          |
|                                                                   |
|  Routes -> Middleware (Auth/RBAC/RateLimit/Validate)              |
|         -> Controllers -> Services -> Repositories -> Prisma      |
+--------+--------------------+--------------------+----------------+
         |                    |                    |
         v                    v                    v
+----------------+   +-----------------+   +------------------------+
|   Supabase     |   |    Razorpay     |   |        Resend          |
| - PostgreSQL   |   | - Order Create  |   | - Transactional Emails |
| - Private S3   |   | - Signature Ver |   | - Delivery Status Logs |
|   Storage      |   | - Webhooks      |   |                        |
+----------------+   +-----------------+   +------------------------+
```

---

## 2. Monorepo Folder Structure

```text
Xerox automation system/       (PrintFlow root)
├── client/                    # Next.js App Router frontend
│   ├── src/
│   │   ├── app/
│   │   │   ├── (public)/      # Landing page, order wizard, tracking page
│   │   │   ├── admin/         # Admin login, dashboard, orders, pricing, reports
│   │   │   └── layout.tsx
│   │   ├── components/
│   │   │   ├── ui/            # shadcn/ui primitives
│   │   │   ├── customer/      # Upload dropzone, page-range picker, quote view
│   │   │   └── admin/         # Order table, quote builder, status timeline
│   │   ├── lib/
│   │   │   ├── api-client.ts  # Typed fetch wrapper
│   │   │   ├── validators.ts  # Shared client-side Zod schemas
│   │   │   └── formatters.ts  # Paise -> INR currency, date-fns helpers
│   │   └── types/
│   ├── .env.example
│   └── package.json
│
├── server/                    # Express.js TypeScript backend
│   ├── prisma/
│   │   ├── schema.prisma      # PostgreSQL data model
│   │   ├── migrations/
│   │   └── seed.ts            # Initial shop & admin bootstrap (non-prod test data)
│   ├── src/
│   │   ├── config/            # Env validation (Zod), CORS, logger, Supabase, Razorpay, Resend
│   │   ├── middleware/        # auth, rbac, rateLimit, validate, errorHandler, rawBody
│   │   ├── routes/            # Versioned REST route definitions (/api/v1/...)
│   │   ├── controllers/       # HTTP request/response mapping only
│   │   ├── services/          # Business logic (pricing, quotes, orders, pdf, payment, email, retention)
│   │   ├── repositories/      # Prisma queries isolated from business rules
│   │   ├── schemas/           # Zod request/response validation schemas
│   │   ├── templates/         # Responsive HTML email templates for Resend
│   │   ├── jobs/              # Retention cleanup & expired-quote tasks
│   │   ├── utils/             # Page range parser, token generator, crypto helpers
│   │   └── app.ts / server.ts
│   ├── tests/                 # Vitest unit & integration tests
│   ├── .env.example
│   └── package.json
│
├── docs/
│   ├── REQUIREMENTS.md
│   ├── ARCHITECTURE.md
│   ├── DATABASE_DESIGN.md
│   ├── API_DOCUMENTATION.md
│   └── IMPLEMENTATION_PLAN.md
│
└── README.md
```

---

## 3. Backend Layering Rules

Every feature follows strict separation of concerns:
1. **Routes (`src/routes/`)**: Bind HTTP paths, rate limiters, auth middleware, Zod validation middleware, and controller methods.
2. **Middleware (`src/middleware/`)**:
   - `authenticateAdmin`: Verifies `HttpOnly` JWT/session cookie against `AdminUser` & `AdminSession`.
   - `requireRole(...)`: Enforces `OWNER` / `STAFF` permissions.
   - `validate(schema)`: Validates `body`, `params`, and `query` via Zod before controller execution.
   - `rateLimiter`: Stricter limits on public upload, order submission, tracking lookup, and admin login.
   - `rawBody`: Captures raw buffer strictly on `/api/v1/webhooks/razorpay` for HMAC signature verification.
3. **Controllers (`src/controllers/`)**: Extract validated inputs, invoke service methods, return standardized JSON responses (`{ success, data, meta }` or `{ success: false, error }`). Zero SQL/Prisma calls.
4. **Services (`src/services/`)**: Own all domain rules, transactions, state machine transitions, PDF inspection, pricing engine, Razorpay verification, Resend dispatching, and ExcelJS report generation.
5. **Repositories (`src/repositories/`)**: Encapsulate Prisma data access with explicit `shopId` scoping on every query.

---

## 4. Key Architectural Flows

### 4.1 Secure PDF Upload & Validation Flow
1. Client initiates a draft upload session and requests a signed upload URL (`POST /api/v1/uploads/signed-url`) to `shops/{shopId}/quarantine/{draftSessionId}/{uuid}.pdf` so large 100–500 page PDFs show accurate upload progress and bypass Express payload/timeout limits.
2. Client uploads bytes directly to the private Supabase bucket, then immediately calls `POST /api/v1/uploads/finalize` with the storage path.
3. Backend downloads/streams the object from Supabase Storage, checks:
   - Exact byte size <= configurable `MAX_PDF_SIZE_BYTES`.
   - Magic bytes start with `%PDF-`.
   - Parses PDF structure (`pdf-lib` / `pdfjs-dist`), rejecting encrypted/corrupted PDFs and extracting exact `pageCount`.
4. If invalid: deletes object from Supabase Storage and returns `400 INVALID_PDF`.
5. If valid: promotes object to `shops/{shopId}/drafts/{draftSessionId}/{uuid}.pdf`, records `OrderDocument` (`DRAFT_UPLOADED`), and returns `{ documentId, originalFileName, fileSizeBytes, actualPageCount }`.
6. When the order is submitted (`POST /api/v1/orders`), the backend re-verifies all attached `documentId`s, validates every `pageRange` against `actualPageCount`, promotes objects under `shops/{shopId}/orders/{orderId}/{uuid}.pdf`, and creates `Order` + links `OrderDocument` rows atomically.
7. Unclaimed `quarantine/` or `drafts/` objects older than 24 hours are purged by the cleanup job.

### 4.2 Order & Payment State Machine
- **Order Statuses:** `NEW` -> `UNDER_REVIEW` -> `QUOTATION_SENT` -> `CONFIRMED` -> `PROCESSING` -> `READY_FOR_PICKUP` -> `COMPLETED` (or `CANCELLED` from pre-completion states).
- **Payment Statuses:** `NOT_INITIATED` -> `PENDING` -> `PAID` | `FAILED` -> `REFUND_PENDING` -> `REFUNDED`.
- **Guardrails:**
  - Cannot enter `PROCESSING` unless `paymentStatus === 'PAID'` OR admin passes `allowUnpaidOverride: true` with a mandatory `overrideReason` logged to `AuditLog`.
  - Confirming payment (`PAID` + `CONFIRMED`) occurs **only** after server-side Razorpay signature verification (`POST /api/v1/payments/verify`) OR verified webhook (`POST /api/v1/webhooks/razorpay`), inside an atomic DB transaction verifying amount and active quotation version.

### 4.3 Pricing Engine Design
- Pure deterministic TypeScript module (`pricingEngine.ts`) receiving document specs and active DB `PricingRule` + `BindingOption` + `BulkDiscountSlab` rows for `shopId`.
- Returns itemized suggested breakdown + bulk discount + total in **paise**, plus `isComplete: boolean` (false if any required rate is not yet configured by shop owner, never falling back to guessed prices).
- When Admin issues a quotation, the engine snapshot + any manual admin overrides/discounts are persisted into `Quotation.pricingSnapshot` and `QuotationLineItem` rows.

### 4.4 Security & Multi-Tenant Readiness
- Every table carries `shopId`. V1 resolves the active default shop (`SHOP_SLUG` env or single shop row); V2 resolves `shopId` from subdomain/host or authenticated tenant context.
- Admin auth uses `bcrypt` (cost 12) + `HttpOnly`, `Secure`, `SameSite` cookies. For cross-origin deployments (Vercel + Render), recommend a shared parent domain (`print.domain.com` + `api.domain.com`) or Next.js server proxy route handlers so cookies stay first-party.
- Public tracking uses 256-bit random `trackingToken` (never sequential `orderNumber` alone).

---

## 5. Connecting the Existing Photography Website

Because the shop already has an existing photography website, PrintFlow is designed to integrate cleanly without coupling codebases in V1:

1. **Phase 1 — Seamless Navigation & Brand Bridge (V1 Launch):**
   - Add a **"Document Printing / Xerox"** CTA button in the existing photography website's navbar/services page pointing to PrintFlow (e.g., `https://print.yourshopdomain.com` or `https://yourshopdomain.com/print` via reverse proxy).
   - Pass optional attribution query parameter `?source=photography-site` so PrintFlow logs the referral source on orders.
   - Include a "Visit Our Photography Studio" back-link and consistent shop branding (logo, colours, contact info) inside PrintFlow's header/footer.
2. **Phase 2 — Shared Domain & Unified UX (Post-V1):**
   - Serve PrintFlow under a subpath (`/printing`) or subdomain (`print.<domain>`) sharing SSL and brand assets.
   - Optional lightweight "Start Printing" embed widget or REST endpoint on the photography site showing shop printing hours/announcements.
3. **Phase 3 — Future V2 Integration (Out of Scope for V1):**
   - Because `Shop` and `Order` already isolate tenant & order-type boundaries, photo/frame orders and unified customer accounts can later connect via authenticated service-to-service APIs or shared Supabase Postgres schemas without rewriting PrintFlow's core printing workflow.
