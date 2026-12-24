import { getClerkToken } from '../lib/clerkToken';
import { apiError } from './apiError';

const endpoint = `${import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'}/api/upload/transcription`;
const unavailable = 'Local transcription is unavailable. Import SRT or VTT captions instead.';
export const recordingTypes = 'audio/wav,audio/x-wav,audio/mpeg,audio/mp4,audio/x-m4a,video/mp4';

export async function transcribe(file: File, consent: boolean, cancel?: AbortSignal) {
  if (!consent) throw new Error('Consent is required to send this recording.');
  if (!file.size || file.size > 25 * 1024 * 1024 || !recordingTypes.split(',').includes(file.type)) {
    throw new Error('Choose a nonempty WAV, MP3, M4A or MP4 recording up to 25 MiB.');
  }
  const token = await getClerkToken();
  if (!token) throw new Error('Please sign in again to create captions.');
  const headers = { Authorization: `Bearer ${token}` };
  const timeout = AbortSignal.timeout(410_000);
  const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout;
  const options = { headers, signal, redirect: 'error' as const, cache: 'no-store' as const };
  const status = await fetch(endpoint, options);
  if (!status.ok) throw await apiError(status, unavailable);
  if ((await status.json().catch(() => null))?.configured !== true) throw new Error(unavailable);
  const response = await fetch(`${endpoint}?consent=true`, { ...options, method: 'POST', body: file });
  if (!response.ok) throw await apiError(response, unavailable);
  const captions = new File([await response.blob()], `${file.name.replace(/\.[^.]+$/, '') || 'Lecture'}.srt`,
    { type: 'text/plain' });
  if (!captions.size || captions.size > 400_000) throw new Error('No usable captions. Try a shorter clip.');
  return captions;
}
