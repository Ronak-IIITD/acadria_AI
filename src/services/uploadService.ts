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
  progress: number;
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

/**
 * Upload documents to the backend for RAG processing
 * Supports batch uploads up to 100 files
 */
export const uploadDocumentsToBackend = async (
  files: File[],
  onProgress?: (progress: UploadProgress) => void
): Promise<BatchUploadResponse> => {
  const formData = new FormData();
  files.forEach(file => formData.append('files', file));

  const headers = await getAuthHeaders();
  delete headers['Content-Type']; // The browser supplies the multipart boundary.
  const response = await fetch(`${BACKEND_URL}/api/upload`, { method: 'POST', headers, body: formData });
  if (!response.ok) throw await apiError(response, `Upload failed (${response.status})`);

  const data: BatchUploadResponse = await response.json();
  for (const doc of data.documents) {
    onProgress?.({
      filename: doc.filename,
      progress: 100,
      status: doc.status !== 'success' ? 'error' : doc.document_status && doc.document_status !== 'ready'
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

    getAuthHeaders().then((headers) => {
      delete headers['Content-Type'];
      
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

export const getDocumentContent = async (documentId: string): Promise<string> => {
  const response = await fetch(`${BACKEND_URL}/api/documents/${encodeURIComponent(documentId)}/content`, {
    headers: await getAuthHeaders(),
  });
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
