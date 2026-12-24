import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import GoogleDriveImport from '../GoogleDriveImport';

const scope = 'https://www.googleapis.com/auth/drive.file';
const file = { id: 'a_b-1', name: 'notes.txt', mimeType: 'text/plain', downloadUrl: 'https://evil.invalid' };

beforeEach(() => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client.apps.googleusercontent.com');
  vi.stubEnv('VITE_GOOGLE_API_KEY', 'test-key');
  vi.stubEnv('VITE_GOOGLE_APP_ID', '123');
  vi.stubGlobal('fetch', vi.fn(async () => new Response('notes')));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('explains missing configuration without contacting Google', () => {
  vi.stubEnv('VITE_GOOGLE_APP_ID', '');
  render(<GoogleDriveImport disabled={false} onFiles={vi.fn()} />);
  expect(screen.getByText(/Google Drive.*not configured/i)).toBeVisible();
  expect(document.querySelector('script[src*="google.com"]')).toBeNull();
});

it('recovers from blocked scripts without a token request', async () => {
  render(<GoogleDriveImport disabled={false} onFiles={vi.fn()} />);
  fireEvent.click(screen.getByRole('button'));
  document.querySelectorAll('script[src*="google.com"]').forEach(script => fireEvent.error(script));
  expect(await screen.findByRole('alert')).toHaveTextContent(/Google Drive/);
  expect(screen.getByRole('button')).toBeEnabled();
});

async function start(disconnect = true) {
  const onFiles = vi.fn();
  const revoke = vi.fn();
  const dispose = vi.fn();
  let reply!: (data: object) => void;
  const initTokenClient = vi.fn(({ callback }) => ({
    requestAccessToken: () => callback({ access_token: 'temporary', scope }),
  }));
  class PickerBuilder {
    setAppId() { return this; }
    setOAuthToken() { return this; }
    setDeveloperKey() { return this; }
    addView() { return this; }
    enableFeature() { return this; }
    setMaxItems() { return this; }
    setCallback(callback: typeof reply) { reply = callback; return this; }
    build() { return { setVisible: vi.fn(), dispose }; }
  }
  vi.stubGlobal('google', {
    accounts: { oauth2: { initTokenClient, revoke } },
    picker: { PickerBuilder, ViewId: { DOCS: 'docs' }, Feature: { MULTISELECT_ENABLED: 'multi' } },
  });
  const ui = render(<GoogleDriveImport disabled={false} onFiles={onFiles} />);
  fireEvent.click(screen.getByRole('button'));
  const connect = await screen.findByRole('button', { name: /continue with google/i });
  const release = screen.getByRole('checkbox', { name: /disconnect/i });
  expect(release).not.toBeChecked();
  if (disconnect) fireEvent.click(release);
  expect(initTokenClient).not.toHaveBeenCalled();
  fireEvent.click(connect);
  await waitFor(() => expect(reply).toBeTypeOf('function'));
  return { ui, onFiles, revoke, dispose, reply, initTokenClient };
}

it('does not revoke unrelated Google permissions by default', async () => {
  const { reply, revoke, dispose } = await start(false);
  await act(async () => reply({ action: 'cancel' }));
  expect(dispose).toHaveBeenCalledOnce();
  expect(revoke).not.toHaveBeenCalled();
});

it('requests only drive.file and downloads from fixed Drive endpoints before releasing access', async () => {
  const { reply, initTokenClient, onFiles, revoke, dispose } = await start();
  expect(initTokenClient).toHaveBeenCalledWith(expect.objectContaining({
    scope, include_granted_scopes: false, prompt: 'select_account',
  }));
  reply({ action: 'picked', docs: [file, { id: 'doc', name: 'Essay', mimeType: 'application/vnd.google-apps.document' }] });
  await waitFor(() => expect(onFiles).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledWith('https://www.googleapis.com/drive/v3/files/a_b-1?alt=media',
    expect.objectContaining({ redirect: 'error', credentials: 'omit', headers: { Authorization: 'Bearer temporary' } }));
  expect(fetch).toHaveBeenCalledWith('https://www.googleapis.com/drive/v3/files/doc/export?mimeType=application%2Fpdf', expect.anything());
  expect(onFiles.mock.calls[0][0].map((f: File) => [f.name, f.size])).toEqual([['notes.txt', 5], ['Essay.pdf', 5]]);
  expect(revoke).toHaveBeenCalledWith('temporary', expect.any(Function));
  expect(dispose).toHaveBeenCalledOnce();
});

it.each([[{ ...file, id: '../bad' }], [{ ...file, sizeBytes: 52428801 }], Array(11).fill(file)])(
  'rejects malformed and over-limit selections before download %#', async (...docs) => {
    const { reply, revoke } = await start();
    reply({ action: 'picked', docs });
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledOnce();
  },
);

it('cancels a stream that exceeds the byte budget without a Content-Length', async () => {
  const cancel = vi.fn();
  const chunk = new Uint8Array(1024 * 1024);
  vi.mocked(fetch).mockResolvedValueOnce(new Response(new ReadableStream({
    pull(controller) { controller.enqueue(chunk); }, cancel,
  })));
  const { reply, onFiles } = await start();
  reply({ action: 'picked', docs: [file] });
  expect(await screen.findByRole('alert')).toHaveTextContent(/50/);
  expect(cancel).toHaveBeenCalled();
  expect(onFiles).not.toHaveBeenCalled();
});

it('disposes the picker on account unmount and ignores stale selections', async () => {
  const { ui, reply, onFiles, revoke, dispose } = await start();
  ui.unmount();
  await act(async () => reply({ action: 'picked', docs: [file] }));
  expect(dispose).toHaveBeenCalledOnce();
  expect(revoke).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
  expect(onFiles).not.toHaveBeenCalled();
});
