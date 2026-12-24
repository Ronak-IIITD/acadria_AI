import { useEffect, useRef, useState } from 'react';
import { getClerkToken } from '../lib/clerkToken';

const base = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000';
const errors: Record<number, string> = {
  401: 'Sign in again to export narration.',
  403: 'Sign in again to export narration.',
  413: 'Shorten the script before exporting.',
  422: 'Use shorter English sections, up to 6,000 characters and five minutes total. Split long slides.',
  429: 'Narration is busy. Try again shortly.',
  503: 'Offline narration is unavailable on this server.',
  504: 'Narration timed out. Try a shorter script.',
};

type Section = { heading: string; text: string };

function captionTrack(sections: Section[], ends: number[]) {
  const time = (seconds: number) => new Date(seconds * 1000).toISOString().slice(11, 23);
  const cues = sections.map(({ heading, text }, i) => {
    const line = `${heading}. ${text}`.replace(/\s+/g, ' ').replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return `${time(ends[i - 1] ?? 0)} --> ${time(ends[i])}\n${line}`;
  });
  return new Blob([`WEBVTT\n\n${cues.join('\n\n')}\n`], { type: 'text/vtt' });
}

export default function StudioMedia({ kind, sections }: {
  kind: 'slides' | 'podcast'; sections: Section[];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [media, setMedia] = useState<{ url: string; captions?: string; ends: number[] }>();
  const player = useRef<HTMLMediaElement>(null);
  const active = useRef<AbortController | null>(null);
  const video = kind === 'slides';
  const format = video ? 'MP4' : 'WAV';
  useEffect(() => () => {
    active.current?.abort();
    if (media) URL.revokeObjectURL(media.url);
    if (media?.captions) URL.revokeObjectURL(media.captions);
  }, [media]);

  async function prepare() {
    const job = new AbortController();
    active.current = job;
    setBusy(true);
    setError('');
    try {
      const token = await getClerkToken();
      if (!token) return setError(errors[401]);
      const response = await fetch(`${base}/api/studio/narration`, {
        method: 'POST', signal: AbortSignal.any([job.signal, AbortSignal.timeout(35000)]),
        redirect: 'error', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, sections: sections.map(({ heading, text }) => ({ heading, text })) }),
      });
      if (!response.ok) return setError(errors[response.status] ?? 'Could not export narration. Try again.');
      const blob = await response.blob();
      if (!blob.size || blob.type !== (video ? 'video/mp4' : 'audio/wav')) throw new Error();
      if (job.signal.aborted) return;
      const ends = response.headers.get('X-Section-Ends')?.split(',').map(Number) ?? [];
      const timed = ends.length === sections.length && ends.every((end, i) => end > (ends[i - 1] ?? 0) && end <= 300);
      setMedia({ url: URL.createObjectURL(blob), ends: timed ? ends : [],
        captions: timed ? URL.createObjectURL(captionTrack(sections, ends)) : undefined });
    } catch {
      if (!job.signal.aborted) setError('Could not export narration. Check your connection and try again.');
    } finally {
      if (!job.signal.aborted) setBusy(false);
    }
  }

  const Player = video ? 'video' : 'audio';
  return <div className="grid min-w-0 gap-2">
    {media ? <>
      <Player ref={node => { player.current = node; }} aria-label="Narration preview"
        className="w-full max-h-80" src={media.url} controls playsInline>
        {media.captions && <track kind="captions" srcLang="en" label="English sections" src={media.captions} />}
      </Player>
      <div className="studio-row">
        <label>Playback speed<select defaultValue="1" onChange={e => {
          if (player.current) player.current.playbackRate = Number(e.target.value);
        }}>{[0.75, 1, 1.25, 1.5, 2].map(rate => <option key={rate} value={rate}>{rate}×</option>)}</select></label>
        <a className="button-ghost" href={media.url} download={`${kind}.${format.toLowerCase()}`}>Download {format}</a>
        {media.captions && <a href={media.captions} download={`${kind}.vtt`}>Download section captions</a>}
      </div>
      {!!media.ends.length && <details>
        <summary>Jump to section</summary>
        {sections.map(({ heading }, i) => <button type="button" className="block text-accent" key={i}
          onClick={() => { if (player.current) player.current.currentTime = media.ends[i - 1] ?? 0; }}>
          {i + 1}. {heading}
        </button>)}
      </details>}
    </> : <button type="button" className="button-ghost" disabled={busy} onClick={prepare}>
      {busy ? 'Preparing narration…' : `Create narrated ${format}`}
    </button>}
    <small role="status">{media ? 'Ready to download.' : 'English voice · Rendered on your server'}</small>
    {error && <span role="alert">{error}</span>}
  </div>;
}
