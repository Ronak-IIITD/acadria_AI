/** Preserve actionable FastAPI errors, including provider retry guidance. */
export async function apiError(response: Response, fallback: string): Promise<Error> {
  const body = await response.json().catch(() => null);
  const detail = body?.detail ?? body;
  if (typeof detail === 'string' && detail.trim()) return new Error(detail);
  if (typeof detail?.message === 'string') {
    const suggestion = typeof detail.suggestion === 'string' ? detail.suggestion : '';
    return new Error([detail.message, suggestion].filter(Boolean).join(' ') || fallback);
  }
  if (response.status === 401 || response.status === 403) {
    return new Error('Your sign-in could not be verified or access was denied. Please sign in again, then retry.');
  }
  if (response.status === 429) {
    return new Error('Too many requests. Wait a minute and try again.');
  }
  return new Error(fallback);
}
