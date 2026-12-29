import { z } from 'zod';

export const createSignedUploadSchema = z.object({
  draftSessionToken: z.string().min(10, 'Valid draft session token is required'),
  fileName: z.string().trim().min(1).max(255),
  fileSizeBytes: z.number().int().positive('File size must be positive'),
  mimeType: z
    .string()
    .trim()
    .refine((val) => val.toLowerCase() === 'application/pdf', {
      message: 'Only application/pdf MIME type is supported.',
    }),
});

export const finalizeUploadSchema = z.object({
  draftSessionToken: z.string().min(10, 'Valid draft session token is required'),
  storagePath: z.string().min(10, 'Storage path is required').max(500),
  originalFileName: z.string().trim().min(1).max(255),
});

export const documentIdParamSchema = z.object({
  documentId: z.string().guid('Invalid document ID'),
});

export const deleteDraftUploadSchema = z.object({
  draftSessionToken: z.string().min(10, 'Valid draft session token is required'),
});

export type CreateSignedUploadInput = z.infer<typeof createSignedUploadSchema>;
export type FinalizeUploadInput = z.infer<typeof finalizeUploadSchema>;
