# PrintFlow — Online Printing Order Management System

PrintFlow is a production-oriented web platform enabling stationery and printing shop customers to upload PDF documents, configure per-document printing preferences, receive admin-verified quotations, pay online via Razorpay, and track orders via secure tokenized links—backed by a centralized Admin Dashboard.

## Repository Structure

```text
printflow/
├── client/   # Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui (Vercel)
├── server/   # Node.js + Express + TypeScript + Prisma + Zod (Render / Railway)
├── docs/     # Requirements, Architecture, Database, API, Postman & Roadmap docs
└── README.md
```

## Documentation

- [Requirements Specification](./docs/REQUIREMENTS.md)
- [System Architecture](./docs/ARCHITECTURE.md)
- [Database Design](./docs/DATABASE_DESIGN.md)
- [API Documentation](./docs/API_DOCUMENTATION.md)
- [Phased Implementation Plan](./docs/IMPLEMENTATION_PLAN.md)
- [Postman Collection](./docs/PrintFlow.postman_collection.json)

---

## Local Development Setup

### 1. External Accounts & Credentials Required
1. **Supabase** — Pooled `DATABASE_URL` (`?pgbouncer=true`), direct `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and a **private** Storage bucket named `printflow-documents` (never public).
2. **Razorpay (Test Mode first)** — `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
3. **Resend** — `RESEND_API_KEY` and verified sender `EMAIL_FROM`.

### 2. Backend (`server/`)
```bash
cd server
cp .env.example .env
# Fill in DATABASE_URL, DIRECT_URL, JWT_SECRET, CRON_SECRET, SUPABASE_*, RAZORPAY_*, RESEND_*, SEED_OWNER_*
npm install
npx prisma migrate dev --name init
npm run prisma:seed
npm run dev
```

### 3. Frontend (`client/`)
```bash
cd client
cp .env.example .env.local
# Set NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1
npm install
npm run dev
```

---

## Testing Commands

### Backend Unit & Integration Tests (Vitest)
```bash
cd server
npm run typecheck
npm test
```

### Frontend End-to-End Tests (Playwright)
```bash
cd client
npx playwright install chromium   # first time only
npm run build
npm run test:e2e
```

---

## Production Deployment Checklist

1. **Supabase:**
   - Run `npx prisma migrate deploy` against `DIRECT_URL`.
   - Confirm `printflow-documents` bucket is **Private**.
   - Run `npm run prisma:seed` once with initial `SEED_OWNER_*` env vars, then configure production per-page rates, binding fees, and shop contact details in `/admin/pricing`.
2. **Backend (Render / Railway):**
   - Build: `npm install && npx prisma generate && npm run build`
   - Start: `npm start`
   - Configure `NODE_ENV=production`, strong `JWT_SECRET` (32+ chars) and `CRON_SECRET`, `CORS_ORIGIN`, `APP_BASE_URL`, Supabase, Razorpay, and Resend keys.
   - Configure Razorpay Webhook pointing to `https://<api-domain>/api/v1/webhooks/razorpay` for `payment.captured`, `payment.failed`, and `refund.processed`.
   - Optional external cron (recommended if instance sleeps): `POST https://<api-domain>/api/v1/internal/jobs/retention` with header `X-Cron-Secret: <CRON_SECRET>` every 6 hours.
3. **Frontend (Vercel):**
   - Root directory: `client`
   - Set `NEXT_PUBLIC_API_BASE_URL` to `https://<api-domain>/api/v1` (recommended: custom subdomains `print.<domain>` + `api.<domain>` so `HttpOnly` admin session cookies remain first-party).
   - Set `NEXT_PUBLIC_PHOTOGRAPHY_SITE_URL` if linking back to your photography studio website.
