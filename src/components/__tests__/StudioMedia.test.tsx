import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import StudioDocument from '../StudioDocument';

vi.mock('../../lib/clerkToken', () => ({ getClerkToken: async () => 'session' }));
const section = { heading: 'Water', text: 'Ice melts.' };
const draft = { kind: 'slides' as const, title: 'Study', body: 'Water\nIce melts.',
  data: { sections: [{ ...section, sourceIndexes: [0] }] },
  sources: [{ document_id: 'private', title: 'Notes', quote: 'secret' }] };

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it.each([['slides', 'MP4', 'video/mp4'], ['podcast', 'WAV', 'audio/wav']] as const)(
  'exports only %s text on demand and drops the download when content changes', async (kind, ext, type) => {
    const post = vi.fn().mockResolvedValue(new Response('media', { headers: { 'Content-Type': type, 'X-Section-Ends': '3.5' } }));
    vi.stubGlobal('fetch', post);
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:local');
    const { rerender } = render(<StudioDocument draft={{ ...draft, kind }} onSource={vi.fn()} />);
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(ext) }));
    expect(await screen.findByRole('link', { name: new RegExp(ext) })).toHaveAttribute('href', 'blob:local');
    const player = screen.getByLabelText('Narration preview') as HTMLMediaElement;
    expect(player).toHaveAttribute('controls');
    expect(player.tagName).toBe(kind === 'slides' ? 'VIDEO' : 'AUDIO');
    expect(player.querySelector('track[kind="captions"]')).toHaveAttribute('src', 'blob:local');
    fireEvent.change(screen.getByLabelText('Playback speed'), { target: { value: '1.5' } });
    expect(player.playbackRate).toBe(1.5);
    const [url, options] = post.mock.calls[0];
    expect(url).toMatch(/\/api\/studio\/narration$/);
    expect(options.headers.Authorization).toBe('Bearer session');
    expect(JSON.parse(options.body)).toEqual({ kind, sections: [section] });
    rerender(<StudioDocument draft={{ ...draft, body: 'Edited' }} onSource={vi.fn()} />);
    expect(revoke).toHaveBeenCalledWith('blob:local');
  });

it('reports offline renderer failure without offering a download', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('private', { status: 503 })));
  render(<StudioDocument draft={draft} onSource={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /MP4/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/unavailable/i);
  expect(screen.queryByRole('link')).toBeNull();
});
