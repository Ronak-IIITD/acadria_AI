import { useEffect, useRef, useState } from 'react';

export default function ReadAloud({ label, getText }: { label: string; getText: () => string | Promise<string> }) {
  const active = useRef<AbortController | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => active.current?.abort(), []);
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return null;

  async function read() {
    const synth = window.speechSynthesis;
    const job = new AbortController();
    active.current = job;
    setReading(true);
    setError('');
    job.signal.addEventListener('abort', () => synth.cancel());
    try {
      const text = (await getText()).trim();
      if (job.signal.aborted) return;
      if (!text) throw new Error();
      let offset = 0;
      const speak = () => {
        if (job.signal.aborted) return;
        if (offset === text.length) return finish();
        // Voice availability can change while extracting text or between chunks.
        const voice = synth.getVoices().find(item => item.localService === true);
        if (!voice) return finish('Install a local voice to read aloud on this device.');
        let end = Math.min(offset + 220, text.length);
        if (end < text.length && text.lastIndexOf(' ', end) > offset) end = text.lastIndexOf(' ', end);
        const part = new SpeechSynthesisUtterance(text.slice(offset, end));
        offset = end;
        part.voice = voice;
        part.lang = voice.lang;
        part.onend = speak;
        part.onerror = () => finish('Reading stopped. Check your device voice settings.');
        synth.speak(part);
      };
      speak();
    } catch {
      finish('Could not read this text aloud.');
    }
    function finish(message = '') {
      if (job.signal.aborted) return;
      active.current = null;
      setReading(false);
      setError(message);
    }
  }

  const action = reading ? 'Stop reading' : label;
  return <>
    <button type="button" className="button-ghost" aria-label={action} onClick={() => {
      if (!reading) return void read();
      active.current?.abort();
      active.current = null;
      setReading(false);
    }}>{action}</button>
    {error && <span role="status">{error}</span>}
  </>;
}
