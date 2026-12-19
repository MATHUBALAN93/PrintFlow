# PrintFlow — Database Design (`DATABASE_DESIGN.md`)

Database: **PostgreSQL (Supabase)** accessed via **Prisma ORM**.
Monetary convention: All monetary amounts are stored as **integer paise** (`100 paise = ₹1`) to guarantee exact arithmetic with Razorpay and zero floating-point drift.

---

## 1. Entity-Relationship Overview

```text
Shop (1) ──< AdminUser (N)
  │
  ├──< Customer (N) ──< Order (N)
  │                       ├──< OrderDocument (N)
  │                       ├──< Quotation (N) ──< QuotationLineItem (N)
  │                       ├──< Payment (N) ──< PaymentEvent (N)
  │                       ├──< OrderStatusHistory (N)
  │                       ├──< NotificationLog (N)
  │                       └──< DocumentRetentionLog (N)
  │
  ├──< PricingRule (N)
  ├──< BindingOption (N)
  ├──< BulkDiscountSlab (N)
  └──< AuditLog (N)
```

---

## 2. Enums

- `AdminRole`: `OWNER`, `STAFF`
- `OrderStatus`: `NEW`, `UNDER_REVIEW`, `QUOTATION_SENT`, `CONFIRMED`, `PROCESSING`, `READY_FOR_PICKUP`, `COMPLETED`, `CANCELLED`
- `PaymentStatus`: `NOT_INITIATED`, `PENDING`, `PAID`, `FAILED`, `REFUND_PENDING`, `REFUNDED`
- `PrintSide`: `SINGLE_SIDED`, `DOUBLE_SIDED`
- `PrintType`: `BLACK_AND_WHITE`, `COLOUR`, `MIXED`
- `PageSelectionType`: `ALL`, `CUSTOM`
- `QuotationStatus`: `DRAFT`, `SENT`, `SUPERSEDED`, `EXPIRED`, `ACCEPTED`
- `DocumentStatus`: `DRAFT_UPLOADED`, `ATTACHED`, `DELETED`, `RETAINED`
- `NotificationChannel`: `EMAIL` (extensible later to `WHATSAPP`, `TELEGRAM`)
- `NotificationStatus`: `PENDING`, `SENT`, `FAILED`

---

## 3. Table Specifications

### 3.1 `shops` (Multi-Tenant Root)
| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID` (PK) | Default `gen_random_uuid()` |
| `slug` | `VARCHAR(80)` UNIQUE | e.g. `"main-shop"` in V1 |
| `name` | `VARCHAR(150)` | Shop display name |
| `email` | `VARCHAR(150)` | Official shop email |
| `phone` | `VARCHAR(30)` | Contact phone |
| `address` | `TEXT` | Pickup address |
| `businessHours` | `TEXT` | Displayed on tracking & ready emails |
| `pickupInstructions` | `TEXT` | Default pickup instructions |
| `supportsMixedPrint` | `BOOLEAN` | Configurable shop toggle |
| `maxFileSizeMb` | `INT` | Default `50` |
| `completedRetentionHours` | `INT` | Default `48` |
| `cancelledRetentionHours` | `INT` | Default `48` |
| `defaultQuoteValidityHours` | `INT` | Default `72` |
| `createdAt`, `updatedAt` | `TIMESTAMPTZ` | |

### 3.2 `admin_users` & `admin_sessions`
- **`admin_users`**: `id (UUID PK)`, `shopId (FK)`, `name`, `email (UNIQUE per shop)`, `passwordHash`, `role (AdminRole)`, `isActive`, `lastLoginAt`, `createdAt`, `updatedAt`.
- **`admin_sessions`**: `id (UUID PK)`, `adminUserId (FK)`, `tokenHash (UNIQUE)`, `expiresAt`, `ipAddress`, `userAgent`, `revokedAt`, `createdAt`. Enables instant session revocation & auditability.

### 3.3 `customers`
- `id (UUID PK)`, `shopId (FK)`, `fullName`, `email`, `phone`, `createdAt`, `updatedAt`.
- Index on `(shopId, email)` and `(shopId, phone)` so repeat walk-in/online customers can be matched or grouped cleanly without forcing registration.

### 3.4 `orders`
| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID` (PK) | |
| `shopId` | `UUID` (FK -> `shops`) | Indexed |
| `customerId` | `UUID` (FK -> `customers`) | |
| `orderNumber` | `VARCHAR(30)` UNIQUE | Human-readable, e.g., `PF-20261215-0001` |
| `trackingTokenHash` | `VARCHAR(128)` UNIQUE | SHA-256 hash of 256-bit tracking token |
| `orderStatus` | `OrderStatus` | Default `NEW` |
| `paymentStatus` | `PaymentStatus` | Default `NOT_INITIATED` |
| `activeQuotationId` | `UUID` NULL | Points to latest `Quotation` |
| `totalEstimatedPages` | `INT` | Sum of `(selectedPages * copies)` across docs |
| `customerNotes` | `TEXT` NULL | Optional order-level instructions |
| `adminNotes` | `TEXT` NULL | Internal only (never returned to customer) |
| `cancellationReason` | `TEXT` NULL | Required when `orderStatus = CANCELLED` |
| `unpaidPrintOverride` | `BOOLEAN` | Default `false`; audited if true |
| `unpaidOverrideReason` | `TEXT` NULL | Required if `unpaidPrintOverride = true` |
| `sourceChannel` | `VARCHAR(50)` NULL | e.g. `"direct"`, `"photography-site"` |
| `completedAt` | `TIMESTAMPTZ` NULL | Used to compute document retention eligibility |
| `cancelledAt` | `TIMESTAMPTZ` NULL | |
| `createdAt`, `updatedAt` | `TIMESTAMPTZ` | |

### 3.5 `order_documents`
| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `UUID` (PK) | |
| `shopId` | `UUID` (FK) | |
| `orderId` | `UUID` (FK -> `orders`) NULL | Nullable during pre-submit draft upload; linked on submit |
| `draftSessionId` | `VARCHAR(100)` NULL | Binds uploaded drafts prior to order submission |
| `originalFileName` | `VARCHAR(255)` | Sanitized original filename |
| `storageBucket` | `VARCHAR(100)` | Private bucket name |
| `storagePath` | `VARCHAR(500)` UNIQUE | `shops/{shopId}/orders/{orderId}/{uuid}.pdf` |
| `mimeType` | `VARCHAR(100)` | Verified `application/pdf` |
| `fileSizeBytes` | `BIGINT` | Verified actual size |
| `actualPageCount` | `INT` | Extracted server-side from PDF |
| `pageSelectionType` | `PageSelectionType` | `ALL` or `CUSTOM` |
| `pageRanges` | `VARCHAR(255)` NULL | e.g., `"1-10, 20-30"` |
| `selectedPageCount` | `INT` | Server-computed count of selected pages |
| `printSide` | `PrintSide` | `SINGLE_SIDED` / `DOUBLE_SIDED` |
| `printType` | `PrintType` | `BLACK_AND_WHITE` / `COLOUR` / `MIXED` |
| `colourPageRanges` | `VARCHAR(255)` NULL | Used when `printType = MIXED` |
| `paperSizeCode` | `VARCHAR(30)` | e.g. `A4`, `A3`, `LEGAL` |
| `bindingCode` | `VARCHAR(30)` | e.g. `NONE`, `SPIRAL` |
| `copies` | `INT` | `>= 1` |
| `documentNotes` | `TEXT` NULL | Per-document instructions |
| `status` | `DocumentStatus` | `DRAFT_UPLOADED`, `ATTACHED`, `DELETED`, `RETAINED` |
| `retainIndefinitely` | `BOOLEAN` | Admin hold against auto-deletion |
| `deletedAt` | `TIMESTAMPTZ` NULL | |
| `createdAt`, `updatedAt` | `TIMESTAMPTZ` | |

### 3.6 `pricing_rules`, `binding_options`, `bulk_discount_slabs`
- **`pricing_rules`**:
  - `id (UUID PK)`, `shopId (FK)`, `paperSizeCode` (`A4`, `A3`, `LEGAL`, ...), `paperSizeLabel`, `printType` (`BLACK_AND_WHITE` / `COLOUR`), `printSide` (`SINGLE_SIDED` / `DOUBLE_SIDED`), `pricePerPagePaise (INT)`, `minPages (INT DEFAULT 1)`, `maxPages (INT NULL)`, `isActive (BOOLEAN)`, `createdAt`, `updatedAt`.
- **`binding_options`**:
  - `id (UUID PK)`, `shopId (FK)`, `code` (`NONE`, `SPIRAL`, ...), `label`, `pricePerCopyPaise (INT)`, `isActive (BOOLEAN)`, `sortOrder (INT)`.
- **`bulk_discount_slabs`**:
  - `id (UUID PK)`, `shopId (FK)`, `name`, `minTotalPages (INT)`, `maxTotalPages (INT NULL)`, `discountPercent (DECIMAL(5,2))`, `requiresAdminApproval (BOOLEAN)`, `isActive (BOOLEAN)`.

### 3.7 `quotations` & `quotation_line_items` (Versioned & Immutable Once Sent)
- **`quotations`**:
  - `id (UUID PK)`, `shopId (FK)`, `orderId (FK)`, `version (INT)` (unique `(orderId, version)`), `status (QuotationStatus)`, `suggestedSubtotalPaise (INT)`, `subtotalPaise (INT)`, `discountPaise (INT)`, `bindingTotalPaise (INT)`, `extraChargesPaise (INT)`, `totalAmountPaise (INT)`, `pricingSnapshot (JSONB)` (frozen copy of pricing rules & slabs used), `adminAdjustmentNote (TEXT NULL)`, `validUntil (TIMESTAMPTZ)`, `createdByAdminId (FK)`, `sentAt (TIMESTAMPTZ NULL)`, `supersededAt (TIMESTAMPTZ NULL)`, `createdAt`.
- **`quotation_line_items`**:
  - `id (UUID PK)`, `quotationId (FK)`, `orderDocumentId (FK NULL)`, `description`, `pageCount (INT)`, `copies (INT)`, `unitPricePaise (INT)`, `bindingFeePaise (INT)`, `lineTotalPaise (INT)`.

### 3.8 `payments` & `payment_events`
- **`payments`**:
  - `id (UUID PK)`, `shopId (FK)`, `orderId (FK)`, `quotationId (FK)`, `provider` (`"RAZORPAY"`), `gatewayOrderId (VARCHAR UNIQUE)`, `gatewayPaymentId (VARCHAR UNIQUE NULL)`, `amountPaise (INT)`, `currency (VARCHAR(10) DEFAULT 'INR')`, `status (PaymentStatus)`, `failureReason (TEXT NULL)`, `verifiedAt (TIMESTAMPTZ NULL)`, `refundId (VARCHAR NULL)`, `refundedAt (TIMESTAMPTZ NULL)`, `createdAt`, `updatedAt`.
- **`payment_events`**:
  - `id (UUID PK)`, `paymentId (FK NULL)`, `gatewayOrderId (VARCHAR NULL)`, `gatewayEventId (VARCHAR UNIQUE NULL)` (deduplicates Razorpay webhook retries), `eventType (VARCHAR)`, `signatureVerified (BOOLEAN)`, `payloadSanitized (JSONB)`, `processedAt (TIMESTAMPTZ)`, `createdAt`.

### 3.9 `order_status_history`, `notification_logs`, `document_retention_logs`, `audit_logs`
- **`order_status_history`**: `id`, `orderId (FK)`, `fromStatus (OrderStatus NULL)`, `toStatus (OrderStatus)`, `changedByType` (`SYSTEM`, `ADMIN`, `WEBHOOK`), `changedByAdminId (FK NULL)`, `reason (TEXT NULL)`, `createdAt`.
- **`notification_logs`**: `id`, `shopId (FK)`, `orderId (FK)`, `channel (NotificationChannel)`, `templateKey (VARCHAR)`, `recipientEmail (VARCHAR)`, `subject (VARCHAR)`, `status (NotificationStatus)`, `providerMessageId (VARCHAR NULL)`, `errorMessage (TEXT NULL)`, `retryCount (INT DEFAULT 0)`, `sentAt (TIMESTAMPTZ NULL)`, `createdAt`.
- **`document_retention_logs`**: `id`, `shopId (FK)`, `orderId (FK)`, `orderDocumentId (FK)`, `storagePath`, `action` (`DELETED`, `SKIPPED_RETAINED`, `SKIPPED_ACTIVE_DISPUTE`, `FAILED`), `reason`, `executedAt`.
- **`audit_logs`**: `id`, `shopId (FK)`, `actorAdminId (FK NULL)`, `action`, `entityType`, `entityId`, `metadata (JSONB)`, `ipAddress`, `createdAt`.

---

## 4. Key Indexes & Integrity Rules

1. `orders(shopId, orderStatus, createdAt DESC)` — fast Admin dashboard counts and filtered order lists.
2. `orders(shopId, paymentStatus)` — fast pending/paid filtering.
3. `orders(trackingTokenHash)` UNIQUE — O(1) secure public tracking lookup.
4. `quotations(orderId, version)` UNIQUE — prevents duplicate quotation versions.
5. `payments(gatewayPaymentId)` UNIQUE & `payment_events(gatewayEventId)` UNIQUE — strict idempotency against duplicate webhook delivery or replay.
6. Application-level + DB transaction checks ensure only one `Quotation` per order has `status = 'SENT'` at any time.
