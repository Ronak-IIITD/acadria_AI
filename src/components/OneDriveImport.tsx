import { useLayoutEffect, useRef, useState } from 'react';
import { oneDrive, prepareLogin, unavailable, type DriveItem } from '../lib/oneDrive';
import WorkspaceDialog from './WorkspaceDialog';

interface Props {
  disabled: boolean;
  onFiles: (files: File[]) => void;
}

type Drive = ReturnType<typeof oneDrive>;
type Page = Awaited<ReturnType<Drive['list']>>;

export default function OneDriveImport({ disabled, onFiles }: Props) {
  const clientId = import.meta.env.VITE_ONEDRIVE_CLIENT_ID?.trim();
  const configured = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(clientId);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  return <>
    <button type="button" className="workspace-paste" disabled={!configured || disabled} onClick={() => setOpen(true)}>
      {configured ? 'OneDrive' : 'OneDrive (not configured)'}
    </button>
    {open && !disabled && <Picker clientId={clientId} onFiles={onFiles} close={() => setOpen(false)} />}
  </>;
}

function Picker({ clientId, onFiles, close }: Pick<Props, 'onFiles'> & { clientId: string; close: () => void }) {
  const session = useRef<AbortController | null>(null);
  const [app, setApp] = useState<Awaited<ReturnType<typeof prepareLogin>>>();
  const [drive, setDrive] = useState<Drive>();
  const [page, setPage] = useState<Page>();
  const [folders, setFolders] = useState<DriveItem[]>([]);
  const [pages, setPages] = useState<string[]>([]);
  const [selected, setSelected] = useState<DriveItem>();
  const [busy, setBusy] = useState('Preparing sign-in…');
  const [error, setError] = useState('');

  // AuthGate remounts the dashboard for each owner. Keep all access scoped to this dialog.
  useLayoutEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    prepareLogin(clientId).then(client => {
      if (!controller.signal.aborted) setApp(client);
    }).catch(() => {
      if (!controller.signal.aborted) setError('Could not start sign-in. Close OneDrive and try again.');
    }).finally(() => { if (!controller.signal.aborted) setBusy(''); });
    return () => controller.abort();
  }, [clientId]);

  async function browse(path: DriveItem[], history: string[] = []) {
    const signal = session.current!.signal;
    setError('');
    setSelected(undefined);
    setBusy(drive ? 'Loading files…' : 'Signing in…');
    try {
      let connection = drive;
      if (!connection) {
        const { accessToken } = await app!.loginPopup({ scopes: ['Files.Read'], prompt: 'select_account' });
        if (!accessToken) throw new Error('No token');
        connection = oneDrive(accessToken, signal);
      }
      const result = await connection.list(path.at(-1), history.at(-1));
      if (signal.aborted) return;
      setDrive(connection);
      setFolders(path);
      setPages(history);
      setPage(result);
    } catch {
      if (!signal.aborted) setError('Could not open OneDrive. Allow Microsoft sign-in popups and try again.');
    } finally {
      if (!signal.aborted) setBusy('');
    }
  }

  async function submit() {
    if (!drive || !selected) return;
    const signal = session.current!.signal;
    setBusy('Downloading…');
    setError('');
    try {
      const file = await drive.download(selected);
      if (signal.aborted) return;
      close();
      onFiles([file]);
    } catch {
      if (signal.aborted) return;
      setBusy('');
      setError('Could not download this file. Reopen OneDrive to refresh the list or upload from your device.');
    }
  }

  return <WorkspaceDialog label="OneDrive" onClose={close}>
    <div className="workspace-dialog-panel study-form">
      <h2>OneDrive</h2>
      <p>Microsoft grants read access to your files. Only the file you choose will be copied to your study materials.</p>
      {page && <>
        <h3 className="break-words">{folders.at(-1)?.name ?? 'My files'}</h3>
        {(folders.length > 0 || pages.length > 0 || page.next) && <div className="flex flex-wrap gap-3">
          {folders.length > 0 && <button type="button" disabled={!!busy} onClick={() => browse(folders.slice(0, -1))}>Up one folder</button>}
          {pages.length > 0 && <button type="button" disabled={!!busy} onClick={() => browse(folders, pages.slice(0, -1))}>Previous page</button>}
          {page.next && <button type="button" disabled={!!busy} onClick={() => browse(folders, [...pages, page.next!])}>Next page</button>}
        </div>}
        <ul className="max-h-60 overflow-auto text-left">
          {page.items.map(entry => {
            const reason = unavailable(entry);
            return <li key={entry.id} className="py-1 break-words">
              {entry.folder ? <button type="button" className="text-accent" disabled={!!busy}
                onClick={() => browse([...folders, entry])}>Folder: <span>{entry.name}</span></button> :
                <label className="flex items-center gap-2">
                  <input type="radio" name="onedrive" disabled={!!busy || !!reason}
                    checked={selected === entry} onChange={() => setSelected(entry)} />
                  <span className="min-w-0">{entry.name}</span>
                  {reason && <span className="text-xs text-secondary">{reason}</span>}
                </label>}
            </li>;
          })}
          {!page.items.length && <li>No files in this folder.</li>}
        </ul>
      </>}
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="study-actions">
        <button type="button" onClick={close}>Cancel</button>
        {page ? <button type="button" disabled={!selected || !!busy} onClick={submit}>Import file</button> :
          app && <button type="button" disabled={!!busy} onClick={() => browse([])}>Sign in with Microsoft</button>}
      </div>
    </div>
  </WorkspaceDialog>;
}
