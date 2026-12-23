import { apiError } from './apiError';
import type { StudyFile } from '../types';
const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000';

import { getClerkToken } from '../lib/clerkToken';

const getAuthHeaders = async (): Promise<Record<string, string>> => {
  const token = await getClerkToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  return headers;
};

export interface UploadProgress {
  filename: string;
  progress: number; // Transfer completion only; indexing may still be in progress.
  status: 'pending' | 'processing' | 'completed' | 'error';
  error?: string;
}

export interface UploadResult {
  document_status?: StudyFile['status'];
  coverage?: StudyFile['coverage'];
  source_version?: string;
  filename: string;
  document_id?: string;
  status: 'success' | 'error';
  chunks?: number;
  error?: string;
}

export interface BatchUploadResponse {
  documents: UploadResult[];
  total: number;
  successful: number;
  failed: number;
  batch_id: string;
}

async function authenticatedUploadHeaders() {
  const headers = await getAuthHeaders();
  if (!headers.Authorization) throw new Error('Please sign in again before uploading sources.');
  return headers;
}

async function uploadHeaders() {
  const headers = await authenticatedUploadHeaders();
  delete headers['Content-Type']; // The browser supplies the multipart boundary.
  return headers;
}

export async function importWebPage(url: string): Promise<UploadResult & { size: number }> {
  const headers = await authenticatedUploadHeaders();
  const unconfirmed = new Error('Could not confirm the import. Check your materials before trying again.');
  const response = await fetch(`${BACKEND_URL}/api/upload/web`, {
    method: 'POST', headers, body: JSON.stringify({ url }), redirect: 'error', signal: AbortSignal.timeout(120_000),
  }).catch(() => null);
  if (!response || response.status >= 500 || response.status === 408) throw unconfirmed;
  if (!response.ok) throw await apiError(response, 'Could not import this page. Check the URL.');

  const doc = await response.json().catch(() => null);
  if (doc?.status === 'error' && !doc.document_id && typeof doc.error === 'string' && doc.error.trim()) {
    throw new Error(doc.error);
  }
  if (typeof doc?.document_id !== 'string' || !doc.document_id.trim() ||
      typeof doc.filename !== 'string' || !doc.filename.endsWith('.txt') ||
      !Number.isSafeInteger(doc.size) || doc.size <= 0 ||
      (doc.status !== 'success' && !(doc.status === 'error' && doc.document_status === 'failed')) ||
      (doc.document_status !== undefined && !['ready', 'partial', 'failed', 'processing', 'uploading'].includes(doc.document_status)) ||
      (doc.error != null && typeof doc.error !== 'string')) throw unconfirmed;
  return doc;
}

export const uploadDocumentsToBackend = async (
  files: File[],
  onProgress?: (progress: UploadProgress) => void,
  signal?: AbortSignal,
): Promise<BatchUploadResponse> => {
  const formData = new FormData();
  files.forEach(file => formData.append('files', file));

  const headers = await uploadHeaders();
  const response = await fetch(`${BACKEND_URL}/api/upload`, { method: 'POST', headers, body: formData, signal });
  if (!response.ok) throw await apiError(response, `Upload failed (${response.status})`);

  const data: BatchUploadResponse = await response.json().catch(() => null);
  if (!Array.isArray(data?.documents) || data.documents.length !== files.length ||
      data.documents.some((doc, index) => doc?.filename !== files[index].name ||
        !['success', 'error'].includes(doc.status) ||
        ((doc.status === 'success' || doc.document_id != null) &&
          (typeof doc.document_id !== 'string' || !doc.document_id.trim())) ||
        (doc.error != null && typeof doc.error !== 'string'))) {
    throw new Error('Could not confirm upload results. Check your materials before trying again.');
  }
  for (const doc of data.documents) {
    onProgress?.({
      filename: doc.filename,
      progress: 100,
      status: doc.status !== 'success' || doc.document_status === 'failed' ? 'error' :
        doc.document_status === 'processing' || doc.document_status === 'uploading'
        ? 'processing' : 'completed',
      error: doc.error,
    });
  }
  return data;
};

/**
 * Upload a single file with progress tracking using XMLHttpRequest
 */
export const uploadSingleFile = (
  file: File,
  onProgress: (progress: number) => void,
  signal?: AbortSignal
): Promise<UploadResult> => {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) {
        const progress = Math.round((event.loaded / event.total) * 100);
        onProgress(progress);
      }
    });

    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText);
          const doc = data.documents?.[0];
          resolve({
            filename: file.name,
            document_id: doc?.document_id,
            status: doc?.status === 'success' ? 'success' : 'error',
            chunks: doc?.chunks,
            document_status: doc?.document_status,
            coverage: doc?.coverage,
            source_version: doc?.source_version,
            error: doc?.error
          });
        } catch {
          resolve({
            filename: file.name,
            status: 'error',
            error: 'Failed to parse response'
          });
        }
      } else {
        resolve({
          filename: file.name,
          status: 'error',
          error: `Upload failed: ${xhr.status}`
        });
      }
    });

    xhr.addEventListener('error', () => {
      resolve({
        filename: file.name,
        status: 'error',
        error: 'Network error'
      });
    });

    xhr.addEventListener('abort', () => {
      resolve({
        filename: file.name,
        status: 'error',
        error: 'Upload cancelled'
      });
    });

    uploadHeaders().then((headers) => {
      xhr.open('POST', `${BACKEND_URL}/api/upload`);
      Object.entries(headers).forEach(([key, value]) => {
        xhr.setRequestHeader(key, String(value));
      });

      const formData = new FormData();
      formData.append('files', file);
      
      xhr.send(formData);
    }).catch(reject);

    if (signal) {
      signal.addEventListener('abort', () => {
        xhr.abort();
      });
    }
  });
};

/**
 * Delete a document from the backend
 */
export const deleteDocumentFromBackend = async (documentId: string): Promise<boolean> => {
  try {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${BACKEND_URL}/api/documents/${documentId}`, {
      method: 'DELETE',
      headers
    });

    return response.ok;
  } catch {
    return false;
  }
};

/**
 * List all documents from the backend
 */
export interface StoredDocument {
  status?: StudyFile['status'];
  coverage?: StudyFile['coverage'];
  source_version?: string | null;
  error?: string | null;
  id: string;
  filename: string;
  chunks: number;
  size: number;
  created_at?: string | null;
}

export const listDocumentsFromBackend = async (): Promise<{ documents: StoredDocument[] }> => {
  const response = await fetch(`${BACKEND_URL}/api/documents`, { headers: await getAuthHeaders() });
  if (response.status === 401 || response.status === 403) {
    throw new Error('Your sign-in could not be verified or access was denied. Please sign in again, then retry.');
  }
  if (!response.ok) throw new Error('Could not load your documents. Please try again.');
  return response.json();
};

export async function getDocumentPreview(documentId: string, sourceVersion?: string, signal?: AbortSignal): Promise<string> {
  const headers = await getAuthHeaders();
  if (!headers.Authorization) throw new Error('Please sign in to preview this document.');
  const query = sourceVersion === undefined ? '' : `?source_version=${encodeURIComponent(sourceVersion)}`;
  const response = await fetch(`${BACKEND_URL}/api/documents/${encodeURIComponent(documentId)}/preview${query}`, {
    headers, signal,
  });
  const data = response.ok ? await response.json().catch(() => null) : null;
  if (typeof data?.text !== 'string' || !data.text.trim() ||
      (sourceVersion !== undefined && sourceVersion !== data.source_version)) {
    throw new Error('Could not load this document preview.');
  }
  return data.text;
}

export const getDocumentContent = async (documentId: string, version?: string): Promise<string> => {
  const query = version ? `?source_version=${encodeURIComponent(version)}` : '';
  const response = await fetch(`${BACKEND_URL}/api/documents/${encodeURIComponent(documentId)}/content${query}`, {
    headers: await getAuthHeaders(),
  });
  if (response.status === 409) throw new Error('This source version is unavailable. Reload your materials.');
  if (!response.ok) throw new Error('Could not open the original file. Please upload it again.');
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1]);
    reader.onerror = () => reject(new Error('Could not read the downloaded file.'));
    reader.readAsDataURL(blob);
  });
};

/**
 * Get upload progress for a batch
 */
export const getUploadProgress = async (batchId: string): Promise<UploadProgress | null> => {
  try {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${BACKEND_URL}/api/upload/progress/${batchId}`, {
      method: 'GET',
      headers
    });

    if (!response.ok) {
      return null;
    }

    return await response.json();
  } catch {
    return null;
  }
};
