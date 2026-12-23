import { Router } from 'express';
import * as uploadController from '../controllers/upload.controller';
import { uploadRateLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import {
  createSignedUploadSchema,
  deleteDraftUploadSchema,
  documentIdParamSchema,
  finalizeUploadSchema,
} from '../schemas/upload.schema';

export const uploadRouter = Router();

uploadRouter.post('/uploads/session', uploadRateLimiter, uploadController.createSession);

uploadRouter.post(
  '/uploads/signed-url',
  uploadRateLimiter,
  validate({ body: createSignedUploadSchema }),
  uploadController.createSignedUpload
);

uploadRouter.post(
  '/uploads/finalize',
  uploadRateLimiter,
  validate({ body: finalizeUploadSchema }),
  uploadController.finalizeUpload
);

uploadRouter.delete(
  '/uploads/:documentId',
  uploadRateLimiter,
  validate({ params: documentIdParamSchema, body: deleteDraftUploadSchema }),
  uploadController.deleteDraft
);
