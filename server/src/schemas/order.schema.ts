import { z } from 'zod';

export const orderDocumentPreferenceSchema = z
  .object({
    documentId: z.string().guid('Invalid document ID'),
    printSide: z.enum(['SINGLE_SIDED', 'DOUBLE_SIDED']),
    printType: z.enum(['BLACK_AND_WHITE', 'COLOUR', 'MIXED']),
    paperSizeCode: z
      .string()
      .trim()
      .min(1)
      .max(30)
      .transform((v) => v.toUpperCase()),
    bindingCode: z
      .string()
      .trim()
      .min(1)
      .max(30)
      .transform((v) => v.toUpperCase()),
    copies: z.number().int().min(1, 'Minimum 1 copy').max(500, 'Maximum 500 copies per document'),
    pageSelectionType: z.enum(['ALL', 'CUSTOM']),
    pageRanges: z.string().trim().max(255).nullable().optional(),
    colourPageRanges: z.string().trim().max(255).nullable().optional(),
    documentNotes: z.string().trim().max(1000).nullable().optional(),
  })
  .refine(
    (doc) =>
      doc.pageSelectionType !== 'CUSTOM' ||
      (typeof doc.pageRanges === 'string' && doc.pageRanges.trim().length > 0),
    {
      message: 'Custom page ranges are required when pageSelectionType is CUSTOM.',
      path: ['pageRanges'],
    }
  );

export const createOrderSchema = z.object({
  draftSessionToken: z.string().min(10, 'Valid draft session token is required'),
  customer: z.object({
    fullName: z.string().trim().min(2, 'Full name is required').max(150),
    email: z.string().trim().email('Valid email address is required').max(150),
    phone: z
      .string()
      .trim()
      .regex(/^[+\d\s()-]{7,20}$/, 'Enter a valid phone number'),
  }),
  customerNotes: z.string().trim().max(1500).nullable().optional(),
  sourceChannel: z.string().trim().max(50).nullable().optional(),
  documents: z
    .array(orderDocumentPreferenceSchema)
    .min(1, 'At least one uploaded PDF document is required'),
});

export const trackTokenParamSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/i, 'Invalid tracking token'),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
