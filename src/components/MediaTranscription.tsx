import { useEffect, useRef, useState } from 'react';
import { recordingTypes, transcribe } from '../services/transcription';
import WorkspaceDialog from './WorkspaceDialog';

interface Props {
  disabled?: boolean;
  onCaptions: (file: File) => void;
}

export default function MediaTranscription({ disabled, onCaptions }: Props) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File>();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  function close() {
    active.current?.abort();
    active.current = null;
    setOpen(false);
    setFile(undefined);
    setConsent(false);
    setBusy(false);
    setError('');
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!file || !consent || disabled || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    try {
      const captions = await transcribe(file, consent, controller.signal);
      if (controller.signal.aborted) return;
      close();
      onCaptions(captions);
    } catch (cause) {
      if (controller.signal.aborted) return;
      active.current = null;
      setBusy(false);
      setError(cause instanceof Error && !(cause instanceof TypeError)
        ? cause.message : 'Could not reach transcription. Check your connection or import captions.');
    }
  }

  return <>
    <button type="button" className="workspace-paste" disabled={disabled} onClick={() => setOpen(true)}>Audio or video</button>
    {open && <WorkspaceDialog label="Create captions" onClose={close}>
      <form className="workspace-dialog-panel study-form" onSubmit={submit}>
        <h2>Transcribe a recording</h2>
        <p>Choose a WAV, MP3, M4A or MP4 file up to 25 MiB and 10 minutes.</p>
        <label>Recording
          <input className="w-full min-w-0" type="file" accept={recordingTypes} disabled={busy}
            onChange={event => { setFile(event.target.files?.[0]); setConsent(false); setError(''); }} />
        </label>
        <p>Whisper runs on the Acadira server. The server deletes temporary files after processing.
          Review the captions before adding them to your materials.</p>
        <label className="grid-cols-[auto_1fr] items-start cursor-pointer">
          <input className="mt-1 size-4" type="checkbox" checked={consent} disabled={busy || !file}
            onChange={event => setConsent(event.target.checked)} />
          I have permission and agree to send this recording to the server for transcription.
        </label>
        {busy && <p role="status">Creating captions… Closing stops waiting. Processing may finish on the server.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="study-actions">
          <button type="button" onClick={close}>{busy ? 'Close' : 'Cancel'}</button>
          <button type="submit" disabled={!file || !consent || busy || disabled}>Create captions</button>
        </div>
      </form>
    </WorkspaceDialog>}
  </>;
}
