import { z } from 'zod';

const limit = 50 * 1024 ** 2;
const selection = z.array(z.object({
  id: z.string().regex(/^[\w-]{1,256}$/),
  name: z.string().min(1).max(400).regex(/^[^/\\\x00-\x1f]+$/),
  mimeType: z.string(),
  sizeBytes: z.coerce.number().int().min(0).max(limit).optional(),
})).min(1).max(10);

export async function googleFiles(docs: unknown, token: string, cancel: AbortSignal) {
  const files: File[] = [];
  let remaining = limit;
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(90_000)]);
  for (const doc of selection.parse(docs)) {
    const pdf = /^application\/vnd\.google-apps\.(document|presentation|spreadsheet|drawing)$/.test(doc.mimeType);
    if (!pdf && !/^.+\.(pdf|txt|docx|md|rtf|pptx|png|jpe?g|csv|tsv|srt|vtt)$/i.test(doc.name)) {
      throw new Error('Unsupported format');
    }
    const suffix = pdf ? '/export?mimeType=application%2Fpdf' : '?alt=media';
    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${doc.id}${suffix}`, {
      headers: { Authorization: `Bearer ${token}` }, signal, credentials: 'omit', redirect: 'error',
      cache: 'no-store', referrerPolicy: 'no-referrer',
    });
    if (!response.ok || !response.body) throw new Error('Download failed');
    const reader = response.body.getReader();
    const parts: BlobPart[] = [];
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        remaining -= value.byteLength;
        if (remaining < 0) throw new Error('Selection too large');
        parts.push(value);
      }
    } finally {
      await reader.cancel();
    }
    const file = new File(parts, pdf ? `${doc.name}.pdf` : doc.name, { type: pdf ? 'application/pdf' : doc.mimeType });
    if (!file.size || (!pdf && doc.sizeBytes && file.size !== doc.sizeBytes)) throw new Error('Incomplete download');
    files.push(file);
  }
  return files;
}

interface Picker { setVisible(visible: boolean): void; dispose(): void }
interface Builder {
  setAppId(id: string): this; setDeveloperKey(key: string): this; setOAuthToken(token: string): this;
  addView(view: string): this; enableFeature(feature: string): this; setMaxItems(count: number): this;
  setCallback(callback: (result: { action: string; docs?: unknown }) => void): this;
  build(): Picker;
}
type GoogleWindow = Window & {
  gapi: { load(name: string, options: object): void };
  google: {
    accounts: { oauth2: {
      initTokenClient(options: object): { requestAccessToken(): void };
      revoke(token: string, callback: () => void): void;
    } };
    picker: { PickerBuilder: new () => Builder; ViewId: { DOCS: string }; Feature: { MULTISELECT_ENABLED: string } };
  };
};

function script(src: string) {
  return new Promise<void>((resolve, reject) => {
    const element = document.createElement('script');
    const timer = setTimeout(() => { element.remove(); reject(); }, 15000);
    element.onload = () => { clearTimeout(timer); resolve(); };
    element.onerror = () => { clearTimeout(timer); element.remove(); reject(); };
    element.src = src;
    document.head.append(element);
  });
}

export async function loadGoogle() {
  const host: Window & Partial<GoogleWindow> = window;
  await Promise.all([
    host.google?.accounts?.oauth2 || script('https://accounts.google.com/gsi/client'),
    host.gapi || host.google?.picker || script('https://apis.google.com/js/api.js'),
  ]);
  if (!host.google?.picker) {
    const api = host.gapi;
    if (!api) throw new Error('Unavailable');
    await new Promise<void>((resolve, reject) =>
      api.load('picker', { callback: resolve, onerror: reject, timeout: 15000, ontimeout: reject }));
  }
  if (!host.google?.accounts?.oauth2 || !host.google.picker) throw new Error('Unavailable');
  return host.google;
}
