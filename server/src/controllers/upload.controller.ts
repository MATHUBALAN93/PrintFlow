import type { NextFunction, Request, Response } from 'express';
import * as uploadService from '../services/upload.service';
import type { CreateSignedUploadInput, FinalizeUploadInput } from '../schemas/upload.schema';

export async function createSession(_req: Request, res: Response, next: NextFunction) {
  try {
    const data = await uploadService.issueUploadSession();
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function createSignedUpload(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await uploadService.requestSignedUploadUrl(req.body as CreateSignedUploadInput);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function finalizeUpload(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await uploadService.finalizeUploadedPdf(req.body as FinalizeUploadInput);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function deleteDraft(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await uploadService.deleteDraftUpload(
      String(req.params.documentId),
      (req.body as { draftSessionToken: string }).draftSessionToken
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}
