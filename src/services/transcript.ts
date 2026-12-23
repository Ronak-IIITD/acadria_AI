function timestamp(value: string) {
  const match = /^(?:(\d\d):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/.exec(value);
  if (!match) return null;
  const [, hours = '00', minutes, seconds, ms] = match;
  return { label: `${hours}:${minutes}:${seconds}.${ms}`,
    time: Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds) + Number(ms) / 1000 };
}

export async function captionsToText(file: File) {
  if (file.size > 400_000) throw new Error('Split captions into files of 400 KB or less.');
  let raw: string;
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new Error('Export captions as UTF-8 and try again.');
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(raw)) throw new Error('Remove binary data from the captions.');
  const blocks = raw.replace(/\r\n?/g, '\n').trim().split(/\n(?:[ \t]*\n)+/);
  if (/\.vtt$/i.test(file.name)) {
    const header = blocks.shift() ?? '';
    if (!/^WEBVTT(?:\s|$)/.test(header) || header.includes('-->')) {
      throw new Error('Include a WEBVTT header and a blank line before the captions.');
    }
  }
  const cues: string[] = [];
  let previous = -1;
  for (const block of blocks) {
    if (/^(NOTE|STYLE|REGION)(?:\s|$)/.test(block)) continue;
    const lines = block.split('\n');
    const index = lines[0].includes('-->') ? 0 : 1;
    const [from, arrow, to] = (lines[index] ?? '').trim().split(/\s+/);
    const start = timestamp(from);
    const end = timestamp(to);
    const text = lines.slice(index + 1).join(' ').trim();
    if (!start || !end || arrow !== '-->' || start.time < previous || start.time >= end.time ||
        !text || text.includes('-->')) throw new Error(`Check caption ${cues.length + 1} for missing text or invalid timing.`);
    previous = start.time;
    cues.push(`[${start.label}] ${text}`);
  }
  if (!cues.length) throw new Error('No timed captions found. Try another export or paste the transcript.');
  const output = cues.join('\n');
  if (output.length > 100_000) throw new Error('Split the transcript into parts of at most 100,000 characters.');
  return output;
}

export function transcriptCues(text: string) {
  if (!text || text.length > 100_000) return null;
  const cues = [];
  for (const line of text.split('\n')) {
    const stamp = timestamp(line.slice(1, 13));
    if (!stamp || line[0] !== '[' || line.slice(13, 15) !== '] ' || !line.slice(15).trim()) return null;
    cues.push({ ...stamp, text: line.slice(15) });
  }
  return cues;
}
