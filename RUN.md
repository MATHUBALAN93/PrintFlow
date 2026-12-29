# How to run PrintFlow

Needs Node.js 20+, a Supabase project (with a PRIVATE bucket `printflow-documents`) and Razorpay test keys.

## Terminal 1: server
    cd server
    cp .env.example .env        # then fill in .env
    npm install
    npx prisma generate
    npx prisma migrate dev --name init
    npm run prisma:seed
    npm run dev                 # http://localhost:4000

## Terminal 2: client
    cd client
    cp .env.example .env.local
    npm install
    npm run dev                 # http://localhost:3000

## Tests
    cd server
    npm test

## Razorpay
- Turn on automatic payment capture in the Razorpay dashboard.
- Webhook URL: https://<public-url>/api/v1/webhooks/razorpay
  Events: payment.captured, payment.failed, refund.processed
- Refunds are manual (Razorpay dashboard).
