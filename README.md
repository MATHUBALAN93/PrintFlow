<<<<<<< HEAD
# PrintFlow — Online Printing Order Management System

PrintFlow is a production-oriented web platform enabling stationery and printing shop customers to upload PDF documents, configure printing preferences, receive admin-verified quotations, pay online via Razorpay, and track orders using secure tokenized links—backed by a centralized Admin Dashboard.

## Repository Structure

```text
├── client/   # Next.js + TypeScript + Tailwind CSS + shadcn/ui (Vercel)
├── server/   # Node.js + Express + TypeScript + Prisma + Zod (Render / Railway)
├── docs/     # Requirements, Architecture, Database, API, and Roadmap docs
└── README.md
```

## Documentation

- [Requirements Specification](./docs/REQUIREMENTS.md)
- [System Architecture](./docs/ARCHITECTURE.md)
- [Database Design](./docs/DATABASE_DESIGN.md)
- [API Documentation](./docs/API_DOCUMENTATION.md)
- [Phased Implementation Plan](./docs/IMPLEMENTATION_PLAN.md)

## Required External Accounts & Credentials (For Setup & Deployment)

1. **Supabase** — PostgreSQL connection strings (`DATABASE_URL`, `DIRECT_URL`), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and a private Storage bucket (`printflow-documents`).
2. **Razorpay** — Test/Live `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`.
3. **Resend** — `RESEND_API_KEY` and a verified sender domain/address (`EMAIL_FROM`).
4. **Hosting & VCS** — GitHub, Vercel (frontend), Render or Railway (backend).

## Status

Currently in **Phase 0 (Architecture & Planning)** awaiting approval before Phase 1 initialization.

=======
# PrintFlow
A System for xerox shops
>>>>>>> 7461424fdc2123817fba4e47d9702729d6666f40
