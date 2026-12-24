import { fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import MediaTranscription from '../MediaTranscription';
import { captionsToText } from '../../services/transcript';
import { transcribe } from '../../services/transcription';
import { getClerkToken } from '../../lib/clerkToken';

vi.mock('../../lib/clerkToken', () => ({ getClerkToken: vi.fn(async () => 'test') }));
afterEach(() => vi.unstubAllGlobals());
const file = new File(['synthetic'], 'Talk.wav', { type: 'audio/wav' });

it('keeps media on device when consent, authentication or configuration is missing', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ configured: false }));
  vi.stubGlobal('fetch', fetch);
  await expect(transcribe(file, false)).rejects.toThrow(/consent/i);
  vi.mocked(getClerkToken).mockResolvedValueOnce(null);
  await expect(transcribe(file, true)).rejects.toThrow(/sign in/i);
  expect(fetch).not.toHaveBeenCalled();
  await expect(transcribe(file, true)).rejects.toThrow(/unavailable/i);
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0][1].body).toBeUndefined();
});

it('requires consent for each recording and returns timed captions for review', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ configured: true }))
    .mockResolvedValueOnce(new Response('1\n00:00:00,000 --> 00:00:01,000\nExample'));
  vi.stubGlobal('fetch', fetch);
  const onCaptions = vi.fn();
  const ui = render(<MediaTranscription onCaptions={onCaptions} />);
  fireEvent.click(ui.getByText('Audio or video'));
  const choose = () => fireEvent.change(ui.getByLabelText('Recording'), { target: { files: [file] } });
  choose();
  const submit = ui.getByText('Create captions');
  expect(submit).toBeDisabled();
  fireEvent.click(ui.getByRole('checkbox'));
  choose();
  expect(submit).toBeDisabled();
  fireEvent.click(ui.getByRole('checkbox'));
  fireEvent.click(submit);
  await waitFor(() => expect(onCaptions).toHaveBeenCalledOnce());
  expect(fetch.mock.calls[1][1]).toMatchObject({ body: file, redirect: 'error', headers: { Authorization: 'Bearer test' } });
  const captions = onCaptions.mock.calls[0][0];
  expect(captions.name).toBe('Talk.srt');
  expect(await captionsToText(captions)).toBe('[00:00:00.000] Example');
});
