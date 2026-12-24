import { useLayoutEffect, useRef, useState } from 'react';
import { googleFiles, loadGoogle } from '../lib/googleDrive';

type Google = Awaited<ReturnType<typeof loadGoogle>>;
const scope = 'https://www.googleapis.com/auth/drive.file';

export default function GoogleDriveImport({ disabled, onFiles }: {
  disabled: boolean; onFiles: (files: File[]) => void;
}) {
  const { VITE_GOOGLE_CLIENT_ID: client, VITE_GOOGLE_API_KEY: key, VITE_GOOGLE_APP_ID: app } = import.meta.env;
  const configured = !!client && !!key && !!app;
  const [google, setGoogle] = useState<Google>();
  const [disconnect, setDisconnect] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const session = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    setGoogle(undefined);
    setBusy(false);
    return () => session.current?.abort();
  }, [disabled]);

  function start() {
    const controller = new AbortController();
    session.current = controller;
    const { signal } = controller;
    setBusy(true);
    setFailed(false);
    function finish(error = false) {
      if (signal.aborted) return;
      controller.abort();
      setBusy(false);
      setGoogle(undefined);
      setFailed(error);
    }
    if (!google) {
      loadGoogle().then(api => {
        if (!signal.aborted) { setGoogle(api); setBusy(false); }
      }, () => finish(true));
      return;
    }
    const { accounts: { oauth2 }, picker } = google;
    const fail = () => finish(true);
    try {
      oauth2.initTokenClient({
        client_id: client, scope, include_granted_scopes: false, prompt: 'select_account',
        error_callback: fail,
        callback: ({ access_token: token, error }: { access_token?: string; error?: string }) => {
          if (!token || error) return fail();
          const release = () => { if (disconnect) oauth2.revoke(token, () => {}); };
          if (signal.aborted) return release();
          signal.addEventListener('abort', release, { once: true });
          let picked = false;
          try {
            const view = new picker.PickerBuilder().setAppId(app).setDeveloperKey(key).setOAuthToken(token)
              .addView(picker.ViewId.DOCS).enableFeature(picker.Feature.MULTISELECT_ENABLED).setMaxItems(10)
              .setCallback(async result => {
                if (signal.aborted || picked) return;
                if (result.action === 'cancel') return finish();
                if (result.action !== 'picked') return;
                picked = true;
                try {
                  const files = await googleFiles(result.docs, token, signal);
                  if (!signal.aborted) { finish(); onFiles(files); }
                } catch { fail(); }
              }).build();
            signal.addEventListener('abort', () => view.dispose(), { once: true });
            view.setVisible(true);
          } catch { fail(); }
        },
      }).requestAccessToken();
    } catch { fail(); }
  }

  return <>
    <button type="button" className="workspace-paste" disabled={!configured || disabled || busy} onClick={start}>
      {!configured ? 'Google Drive (not configured)' : google ? 'Continue with Google' : 'Google Drive'}
    </button>
    {google && !busy && <div className="w-full text-sm">
      <p>Choose up to 10 files (50 MB total) to upload to Acadira. Google documents, sheets, slides and drawings become PDFs.</p>
      <label><input type="checkbox" checked={disconnect} onChange={event => setDisconnect(event.target.checked)} />
        Disconnect all Google permissions for this app after picking files</label>
    </div>}
    {busy && <button type="button" className="workspace-paste" onClick={() => {
      session.current?.abort(); setBusy(false); setGoogle(undefined);
    }}>Cancel Google Drive</button>}
    {failed && <p role="alert">Google Drive import failed. Allow popups and choose supported files up to 50 MB total.</p>}
  </>;
}
