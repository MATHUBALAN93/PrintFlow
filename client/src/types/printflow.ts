export type PrintSide = 'SINGLE_SIDED' | 'DOUBLE_SIDED';
export type PrintType = 'BLACK_AND_WHITE' | 'COLOUR' | 'MIXED';
export type PageSelectionType = 'ALL' | 'CUSTOM';

export type OrderStatus =
  | 'NEW'
  | 'UNDER_REVIEW'
  | 'QUOTATION_SENT'
  | 'CONFIRMED'
  | 'PROCESSING'
  | 'READY_FOR_PICKUP'
  | 'COMPLETED'
  | 'CANCELLED';

export type PaymentStatus =
  | 'NOT_INITIATED'
  | 'PENDING'
  | 'PAID'
  | 'FAILED'
  | 'REFUND_PENDING'
  | 'REFUNDED';

export interface ShopPublicConfig {
  name: string;
  email: string;
  phone: string;
  address: string;
  businessHours: string;
  pickupInstructions: string;
  supportsMixedPrint: boolean;
  maxFileSizeMb: number;
  maxFilesPerOrder: number;
  paperSizes: Array<{ code: string; label: string }>;
  bindingOptions: Array<{ code: string; label: string }>;
}

export interface UploadedPdfDraft {
  localId: string;
  documentId?: string;
  fileName: string;
  fileSizeBytes: number;
  actualPageCount?: number;
  uploadProgress: number;
  status: 'uploading' | 'verifying' | 'ready' | 'error';
  errorMessage?: string;
  // Per-document printing preferences
  printSide: PrintSide;
  printType: PrintType;
  paperSizeCode: string;
  bindingCode: string;
  copies: number;
  pageSelectionType: PageSelectionType;
  pageRanges: string;
  colourPageRanges: string;
  documentNotes: string;
}

export interface TrackedOrderResponse {
  orderNumber: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  totalEstimatedPages: number;
  customerNotes: string | null;
  cancellationReason: string | null;
  createdAt: string;
  completedAt: string | null;
  customer: {
    fullName: string;
    email: string;
    phone: string;
  };
  shop: {
    name: string;
    email: string;
    phone: string;
    address: string;
    businessHours: string;
    pickupInstructions: string;
  };
  documents: Array<{
    id: string;
    originalFileName: string;
    actualPageCount: number;
    selectedPageCount: number;
    pageSelectionType: PageSelectionType;
    pageRanges: string | null;
    printSide: PrintSide;
    printType: PrintType;
    colourPageRanges: string | null;
    paperSizeCode: string;
    bindingCode: string;
    copies: number;
    documentNotes: string | null;
    status: string;
  }>;
  activeQuotation: {
    id: string;
    version: number;
    status: 'SENT' | 'ACCEPTED' | 'EXPIRED';
    subtotalPaise: number;
    discountPaise: number;
    bindingTotalPaise: number;
    extraChargesPaise: number;
    totalAmountPaise: number;
    adminAdjustmentNote: string | null;
    validUntil: string;
    sentAt: string | null;
    isExpired: boolean;
    lineItems: Array<{
      id: string;
      description: string;
      pageCount: number;
      copies: number;
      unitPricePaise: number;
      bindingFeePaise: number;
      lineTotalPaise: number;
    }>;
  } | null;
  canPay: boolean;
  statusHistory: Array<{
    id: string;
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    reason: string | null;
    createdAt: string;
  }>;
}
