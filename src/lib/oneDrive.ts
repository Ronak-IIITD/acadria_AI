import { z } from 'zod';

const drive = 'https://graph.microsoft.com/v1.0/me/drive';
const fields = 'id,name,size,file,folder,eTag';
const item = z.object({
  id: z.string().regex(/^[\w!.-]+$/).refine(id => id !== '.' && id !== '..'),
  name: z.string().min(1).max(400).regex(/^[^/\\\x00-\x1f]+$/),
  size: z.number().int().nonnegative().optional(),
  file: z.object({ mimeType: z.string().optional() }).optional(),
  folder: z.object({}).optional(),
  eTag: z.string().optional(),
});
const listing = z.object({ value: z.array(item).max(200), '@odata.nextLink': z.string().optional() });
const details = item.extend({ '@microsoft.graph.downloadUrl': z.string() });
export type DriveItem = z.infer<typeof item>;

export function unavailable({ name, file, size }: DriveItem) {
  if (!file || !/^.+\.(pdf|txt|docx|md|rtf|pptx|png|jpe?g|csv|tsv|srt|vtt)$/i.test(name)) return 'Unsupported format';
  if (!size) return 'Empty or unknown size';
  if (size > 400_000 && /\.(csv|tsv|srt|vtt)$/i.test(name)) return 'Over 400 KB';
  if (size > 50 * 1024 ** 2) return 'Over 50 MB';
}

export async function prepareLogin(clientId: string) {
  const { PublicClientApplication } = await import('@azure/msal-browser');
  const app = new PublicClientApplication({
    auth: { clientId, authority: 'https://login.microsoftonline.com/common',
      redirectUri: `${location.origin}/onedrive-redirect.html` },
    cache: { cacheLocation: 'memoryStorage' },
  });
  await app.initialize();
  return app;
}

export function oneDrive(token: string, cancel: AbortSignal) {
  async function get(url: string, authenticated: boolean) {
    cancel.throwIfAborted();
    const response = await fetch(url, {
      signal: AbortSignal.any([cancel, AbortSignal.timeout(90_000)]),
      cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      headers: authenticated ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!response.ok) throw new Error('Request failed');
    return response;
  }

  async function list(folder?: DriveItem, continuation?: string) {
    const path = `${drive}/${folder ? `items/${encodeURIComponent(folder.id)}` : 'root'}/children`;
    const url = continuation ?? `${path}?$select=${fields}&$top=100`;
    if (!url.startsWith(`${path}?`)) throw new Error('Invalid continuation');
    const page = listing.parse(await (await get(url, true)).json());
    const next = page['@odata.nextLink'];
    if (next && !next.startsWith(`${path}?`)) throw new Error('Invalid continuation');
    return { items: page.value, next };
  }

  async function download(selected: DriveItem) {
    if (!selected.size || unavailable(selected)) throw new Error('Invalid selection');
    const path = `${drive}/items/${encodeURIComponent(selected.id)}?$select=${fields},@microsoft.graph.downloadUrl`;
    const current = details.parse(await (await get(path, true)).json());
    if (!current.file || current.id !== selected.id || current.name !== selected.name ||
        current.size !== selected.size || current.eTag !== selected.eTag) throw new Error('File changed');

    // Graph's short-lived download URL already authorizes the file request.
    const url = new URL(current['@microsoft.graph.downloadUrl']);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/\.(sharepoint\.com|1drv\.com|onedrive\.live\.com)$/.test(url.hostname)) throw new Error('Invalid host');
    const response = await get(url.href, false);
    if (!response.body) throw new Error('Missing file');
    const reader = response.body.getReader();
    const bytes = new Uint8Array(selected.size);
    let offset = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (offset + value.byteLength > bytes.length) throw new Error('File too large');
        bytes.set(value, offset);
        offset += value.byteLength;
      }
    } finally {
      await reader.cancel();
    }
    if (offset !== bytes.length) throw new Error('Incomplete file');
    return new File([bytes], selected.name, { type: current.file.mimeType });
  }

  return { list, download };
}
