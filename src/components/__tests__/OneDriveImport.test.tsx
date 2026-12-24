import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import OneDriveImport from '../OneDriveImport';

const { configure, login } = vi.hoisted(() => ({ configure: vi.fn(), login: vi.fn() }));
vi.mock('@azure/msal-browser', () => ({
  PublicClientApplication: class {
    constructor(config: unknown) { configure(config); }
    async initialize() {}
    loginPopup = login;
  },
}));

const request = vi.fn();
const onFiles = vi.fn();
const file = { name: 'Notes.pdf', id: '123', file: { mimeType: 'application/pdf' }, size: 3 };
const url = 'https://student-my.sharepoint.com/download?ticket=synthetic';
const metadata = { ...file, '@microsoft.graph.downloadUrl': url };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('VITE_ONEDRIVE_CLIENT_ID', '11111111-2222-3333-4444-555555555555');
  vi.stubGlobal('fetch', request);
  login.mockResolvedValue({ accessToken: 'synthetic' });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function open() {
  const view = render(<OneDriveImport disabled={false} onFiles={onFiles} />);
  fireEvent.click(screen.getByText('OneDrive'));
  expect(login).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByText('Sign in with Microsoft'));
  return view;
}

it('explains missing configuration without contacting Microsoft', () => {
  vi.stubEnv('VITE_ONEDRIVE_CLIENT_ID', '');
  render(<OneDriveImport disabled={false} onFiles={onFiles} />);
  expect(screen.getByText(/OneDrive.*not configured/i)).toBeDisabled();
  expect(configure).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it('browses folders and passes a File only after selection and confirmation', async () => {
  request.mockResolvedValueOnce(Response.json({ value: [{ id: 'folder', name: 'Course', folder: {} }] }))
    .mockResolvedValueOnce(Response.json({ value: [file] }))
    .mockResolvedValueOnce(Response.json(metadata))
    .mockResolvedValueOnce(new Response('abc'));
  await open();
  fireEvent.click(await screen.findByText('Course'));
  fireEvent.click(await screen.findByText(file.name));
  expect(request).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText('Import file'));
  await vi.waitFor(() => expect(onFiles).toHaveBeenCalledOnce());
  expect(configure).toHaveBeenCalledWith(expect.objectContaining({ cache: { cacheLocation: 'memoryStorage' } }));
  expect(login).toHaveBeenCalledWith({ scopes: ['Files.Read'], prompt: 'select_account' });
  for (const [path, options] of request.mock.calls.slice(0, 3)) {
    expect(path).toMatch(/^https:\/\/graph\.microsoft\.com\/v1\.0\/me\/drive\//);
    expect(options).toMatchObject({ redirect: 'error', headers: { Authorization: 'Bearer synthetic' } });
  }
  const [target, options] = request.mock.calls[3];
  expect(target).toBe(url);
  expect(options).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store' });
  expect(options.headers).toBeUndefined();
  const [result] = onFiles.mock.calls[0][0];
  expect(result).toBeInstanceOf(File);
  expect(result.name).toBe(file.name);
  expect(await result.text()).toBe('abc');
});

it('blocks unsupported, empty and oversized selections before downloading', async () => {
  const value = [['Empty.pdf', 0], ['Big.pdf', 50 * 1024 ** 2 + 1], ['Big.csv', 400001], ['Bad.exe', 3]]
    .map(([name, size], index) => ({ ...file, id: `${index}`, name, size }));
  request.mockResolvedValueOnce(Response.json({ value }));
  await open();
  for (const item of value) expect(await screen.findByLabelText(new RegExp(String(item.name)))).toBeDisabled();
  expect(screen.getByText('Import file')).toBeDisabled();
  expect(request).toHaveBeenCalledOnce();
});

it('rejects an off-origin continuation without sending a token', async () => {
  request.mockResolvedValueOnce(Response.json({ value: [], '@odata.nextLink': 'https://example.org/page' }));
  await open();
  await screen.findByRole('alert');
  expect(request).toHaveBeenCalledOnce();
});

it.each(['unsafe host', 'stream exceeds metadata', 'stale metadata'])('fails closed: %s', async reason => {
  const info = { ...metadata };
  if (reason === 'unsafe host') info['@microsoft.graph.downloadUrl'] = 'https://sharepoint.com.example.org/path';
  if (reason === 'stale metadata') info.name = 'Other.pdf';
  request.mockResolvedValueOnce(Response.json({ value: [file] }))
    .mockResolvedValueOnce(Response.json(info)).mockResolvedValueOnce(new Response('abcd'));
  await open();
  fireEvent.click(await screen.findByText(file.name));
  fireEvent.click(screen.getByText('Import file'));
  await screen.findByRole('alert');
  expect(request).toHaveBeenCalledTimes(reason === 'stream exceeds metadata' ? 3 : 2);
  expect(onFiles).not.toHaveBeenCalled();
});

it('discards a pending sign-in when the owner changes', async () => {
  let finish!: (value: unknown) => void;
  login.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const view = await open();
  view.rerender(<OneDriveImport key="new-owner" disabled={false} onFiles={onFiles} />);
  await act(async () => finish({ accessToken: 'old-owner' }));
  expect(request).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('clears selection on page changes and lets the user return', async () => {
  const next = 'https://graph.microsoft.com/v1.0/me/drive/root/children?$skiptoken=x';
  const first = { value: [file], '@odata.nextLink': next };
  request.mockResolvedValueOnce(Response.json(first))
    .mockResolvedValueOnce(Response.json({ value: [{ ...file, name: 'Other.pdf' }] }))
    .mockResolvedValueOnce(Response.json(first));
  await open();
  fireEvent.click(await screen.findByText(file.name));
  fireEvent.click(screen.getByText('Next page'));
  await screen.findByText('Other.pdf');
  expect(request.mock.calls[1][0]).toBe(next);
  expect(screen.getByText('Import file')).toBeDisabled();
  fireEvent.click(screen.getByText('Previous page'));
  expect(await screen.findByLabelText(file.name)).not.toBeChecked();
});

it('aborts the download and drops the selection when disabled', async () => {
  let finish!: (response: Response) => void;
  request.mockResolvedValueOnce(Response.json({ value: [file] }))
    .mockResolvedValueOnce(Response.json(metadata))
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const view = await open();
  fireEvent.click(await screen.findByText(file.name));
  fireEvent.click(screen.getByText('Import file'));
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  view.rerender(<OneDriveImport disabled onFiles={onFiles} />);
  expect(request.mock.calls[2][1].signal.aborted).toBe(true);
  view.rerender(<OneDriveImport disabled={false} onFiles={onFiles} />);
  await act(async () => finish(new Response('abc')));
  expect(onFiles).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});
