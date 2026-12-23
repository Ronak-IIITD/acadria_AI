import { useEffect, useMemo, useRef, useState } from 'react';
import { transcriptCues } from '../services/transcript';

export default function TranscriptReader({ text, quote }: { text: string; quote?: string }) {
  const cues = useMemo(() => transcriptCues(text), [text]);
  const player = useRef<HTMLVideoElement>(null);
  const current = useRef<HTMLLIElement>(null);
  const [recording, setRecording] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<number>();
  useEffect(() => () => { if (recording) URL.revokeObjectURL(recording); }, [recording]);

  function seek(time: number) {
    setError('');
    const media = player.current;
    if (!media || !Number.isFinite(media.duration)) return;
    if (time >= media.duration) {
      setError('This timestamp is past the end of the recording. Check that the files match.');
      return;
    }
    media.currentTime = time;
  }

  useEffect(() => {
    const passage = quote?.trim();
    if (!passage || !cues) return;
    const start = text.indexOf(passage);
    if (start < 0 || start !== text.lastIndexOf(passage)) {
      setError('Could not locate a unique quote. Search the transcript to find the passage.');
      return;
    }
    const index = text.slice(0, start).split('\n').length - 1;
    setSearch('');
    setSelected(index);
    seek(cues[index].time);
  }, [quote, text, cues]);
  useEffect(() => {
    current.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);

  if (!cues) return <pre className="whitespace-pre-wrap break-words">{text}</pre>;
  const query = search.trim().toLowerCase();
  const matches = cues.map((cue, index) => ({ ...cue, index }))
    .filter(cue => `${cue.label} ${cue.text}`.toLowerCase().includes(query));
  return <section aria-label="Transcript" className="space-y-3 min-w-0">
    <p>Choose a matching recording to seek by timestamp. It stays on this device. Reattach it after reopening.</p>
    <label className="block">Local recording
      <input className="block w-full" type="file" accept="audio/mpeg,audio/wav,audio/mp4,audio/ogg,video/mp4,video/webm"
        onChange={event => {
          const file = event.target.files?.[0];
          if (!file) return;
          event.target.value = '';
          if (!file.size || !/^(audio\/(mpeg|wav|x-wav|mp4|ogg)|video\/(mp4|webm))$/.test(file.type)) {
            setError('Choose an MP3, WAV, M4A, OGG, MP4 or WebM recording.');
            return;
          }
          setError('');
          setRecording(URL.createObjectURL(file));
        }} />
    </label>
    {recording && <>
      <video key={recording} ref={player} className="w-full max-h-56" src={recording} controls playsInline
        aria-label="Lecture recording" preload="metadata"
        onLoadedMetadata={() => { if (selected !== undefined) seek(cues[selected].time); }}
        onError={() => setError('Could not play this recording. Check the file or choose another format.')} />
      <button className="underline" onClick={() => { setRecording(''); setError(''); }}>Remove recording</button>
    </>}
    {error && <p role="alert">{error}</p>}
    <label className="block">Search transcript
      <input type="search" className="block w-full rounded border bg-transparent p-2" value={search}
        onChange={event => setSearch(event.target.value)} />
    </label>
    <p role="status">{matches.length} of {cues.length} captions</p>
    <ol className="overflow-auto max-h-[45vh]">
      {matches.map(({ index, time, label, text }) => <li key={index}
        ref={selected === index ? current : undefined} aria-current={selected === index}
        className="py-2 break-words aria-current:bg-selected">
        <button className="underline text-accent tabular-nums py-2 mr-2"
          onClick={() => { setSelected(index); seek(time); }}>{label}</button>
        <span>{text}</span>
      </li>)}
    </ol>
  </section>;
}
