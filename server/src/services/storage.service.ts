import { env } from '../config/env';
import { getSupabaseAdminClient } from '../config/supabase';
import { AppError } from '../utils/errors';

export function buildQuarantinePath(shopId: string, draftSessionId: string, docUuid: string) {
  return `shops/${shopId}/quarantine/${draftSessionId}/${docUuid}.pdf`;
}

export function buildDraftPath(shopId: string, draftSessionId: string, docUuid: string) {
  return `shops/${shopId}/drafts/${draftSessionId}/${docUuid}.pdf`;
}

export function buildOrderPath(shopId: string, orderId: string, docUuid: string) {
  return `shops/${shopId}/orders/${orderId}/${docUuid}.pdf`;
}

export async function createSignedUploadUrl(storagePath: string): Promise<{
  signedUrl: string;
  token: string;
  path: string;
}> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.storage
    .from(env.SUPABASE_STORAGE_BUCKET)
    .createSignedUploadUrl(storagePath);

  if (error || !data) {
    throw new AppError(
      502,
      'STORAGE_UPLOAD_URL_FAILED',
      `Unable to generate signed upload URL: ${error?.message ?? 'unknown error'}`
    );
  }

  return {
    signedUrl: data.signedUrl,
    token: data.token,
    path: data.path,
  };
}

export async function downloadObjectBuffer(storagePath: string): Promise<Buffer> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.storage
    .from(env.SUPABASE_STORAGE_BUCKET)
    .download(storagePath);

  if (error || !data) {
    throw new AppError(
      404,
      'UPLOADED_OBJECT_NOT_FOUND',
      'Uploaded file was not found in storage. Please upload the PDF again.'
    );
  }

  const arrayBuffer = await data.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export async function moveObject(fromPath: string, toPath: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.storage
    .from(env.SUPABASE_STORAGE_BUCKET)
    .move(fromPath, toPath);

  if (error) {
    throw new AppError(
      502,
      'STORAGE_MOVE_FAILED',
      `Failed to promote document in storage: ${error.message}`
    );
  }
}

export async function deleteObject(storagePath: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.storage
    .from(env.SUPABASE_STORAGE_BUCKET)
    .remove([storagePath]);

  if (error) {
    throw new AppError(
      502,
      'STORAGE_DELETE_FAILED',
      `Failed to remove document from storage: ${error.message}`
    );
  }
}

export async function createSignedDownloadUrl(
  storagePath: string,
  expiresInSeconds = 600
): Promise<string> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.storage
    .from(env.SUPABASE_STORAGE_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new AppError(
      502,
      'STORAGE_SIGNED_URL_FAILED',
      `Failed to generate signed download URL: ${error?.message ?? 'unknown error'}`
    );
  }

  return data.signedUrl;
}
