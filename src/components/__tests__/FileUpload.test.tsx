import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import FileUpload from '../FileUpload';
import { importWebPage, uploadDocumentsToBackend } from '../../services/uploadService';

vi.mock('../../services/uploadService', () => ({ uploadDocumentsToBackend: vi.fn(), importWebPage: vi.fn() }));
const upload = vi.mocked(uploadDocumentsToBackend);
const web = vi.mocked(importWebPage);

beforeEach(() => { upload.mockReset(); web.mockReset(); });

it('keeps the local picker available beside consent-based transcription', () => {
  const ui = render(<FileUpload onFilesAdded={vi.fn()} />);
  expect(ui.getByLabelText('Add sources')).toHaveAttribute('multiple');
  expect(ui.getByText(/from your computer/)).toBeVisible();
  fireEvent.click(ui.getByRole('button', { name: 'Audio or video' }));
  expect(ui.getByRole('dialog', { name: 'Create captions' })).toBeVisible();
  expect(upload).not.toHaveBeenCalled();
});

it('explains web imports, blocks unsupported URLs and retains the input on an uncertain result', async () => {
  const added = vi.fn();
  const ui = render(<FileUpload onFilesAdded={added} />);
  const trigger = ui.getByRole('button', { name: 'Web page' });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = ui.getByRole('dialog', { name: 'Web page' });
  for (const text of ['1 MiB', '100,000', 'OpenRouter', 'redirects', 'JavaScript', 'UTC']) {
    expect(dialog).toHaveTextContent(text);
  }
  const input = ui.getByLabelText('Public HTTPS URL');
  expect(input).toHaveFocus();
  const submit = ui.getByText('Import page');
  for (const value of ['', 'http://example.org', 'https://user:p@example.org', 'https://example.org:8443',
    'https://example.org?a', 'https://example.org#', 'https://localhost', 'https://bad host']) {
    fireEvent.change(input, { target: { value } });
    fireEvent.click(submit);
    expect(input).toHaveAttribute('aria-invalid', 'true');
  }
  expect(web).not.toHaveBeenCalled();
  web.mockRejectedValueOnce(new Error('Check your materials before trying again.'));
  fireEvent.change(input, { target: { value: 'https://example.org' } });
  fireEvent.click(submit);
  expect(submit).toBeDisabled();
  expect(await ui.findByText(/Check your materials/)).toBeVisible();
  expect(input).toHaveValue('https://example.org');
  expect(web).toHaveBeenCalledOnce();
  expect(added).not.toHaveBeenCalled();
  fireEvent.click(ui.getByText('Cancel'));
  expect(trigger).toHaveFocus();
});

it.each([['ready', 'Ready'], ['partial', 'Partial'], ['processing', 'Indexing'], ['failed', 'Failed']] as const)(
  'adds a retained %s web snapshot for authenticated reading on demand', async (status, label) => {
    const added = vi.fn();
    const filename = 'Web - example.org - abc.txt';
    const coverage = { unit_type: 'document', unit_count: 1, extracted_units: [0] };
    web.mockResolvedValueOnce({ filename, size: 215, document_id: 'abc', source_version: 'v1', coverage,
      status: status === 'failed' ? 'error' : 'success', document_status: status });
    const ui = render(<FileUpload onFilesAdded={added} />);
    fireEvent.click(ui.getByText('Web page'));
    fireEvent.change(ui.getByLabelText('Public HTTPS URL'), { target: { value: ' https://example.org:443/read ' } });
    fireEvent.click(ui.getByText('Import page'));
    expect(await ui.findByText(label)).toBeVisible();
    expect(web).toHaveBeenCalledWith('https://example.org:443/read');
    expect(added).toHaveBeenCalledWith([expect.objectContaining({
      id: 'abc', name: filename, type: 'TXT', content: '', size: 215, sourceVersion: 'v1', coverage, status,
    })]);
    expect(upload).not.toHaveBeenCalled();
  });

it('previews caption text and timestamps without uploading caption metadata or invalid files', async () => {
  const ui = render(<FileUpload onFilesAdded={vi.fn()} />);
  const files = [
    new File(['WEBVTT\nKind: captions\n\nNOTE private\n\nid\n00:02.100 --> 00:04.000 align:start\nWillow\n3.20 g'], 'Lab.vtt'),
    new File(['1\r\n01:02:03,040 --> 01:02:05,000\r\nGrowth 60%'], 'Review.srt'),
    new File(['1\n00:00:04,000 --> 00:00:03,000\nWrong'], 'bad.srt'),
    new File(['WEBVTT\n\nNOTE empty'], 'empty.vtt'),
    new File(['x'.repeat(400001)], 'large.srt'),
  ];
  fireEvent.change(ui.getByLabelText('Add sources'), { target: { files } });
  const submit = await ui.findByText('Convert and upload');
  expect(ui.getByText(/Willow 3.20 g/)).toBeVisible();
  expect(ui.getByText(/Check caption 1/)).toBeVisible();
  expect(ui.getByText(/No timed captions/)).toBeVisible();
  expect(ui.getByText(/400 KB/)).toBeVisible();
  expect(upload).not.toHaveBeenCalled();
  upload.mockResolvedValueOnce({ documents: [], total: 0, failed: 0, successful: 0, batch_id: 'mock' });
  fireEvent.click(submit);
  const sent = upload.mock.calls[0][0];
  expect(sent.map(f => f.name)).toEqual(['Lab.transcript.txt', 'Review.transcript.txt']);
  expect(await sent[0].text()).toBe('[00:00:02.100] Willow 3.20 g');
  expect(await sent[1].text()).toBe('[01:02:03.040] Growth 60%');
});

it('previews the safe filename and plain text, and blocks invalid or oversized notes', () => {
  const ui = render(<FileUpload onFilesAdded={vi.fn()} />);
  fireEvent.click(ui.getByText('Paste text'));
  fireEvent.change(ui.getByLabelText('Title'), { target: { value: '../Lab:1.TXT' } });
  const notes = ui.getByLabelText('Notes');
  for (const value of ['  ', 'x'.repeat(100001), 'a\0b']) {
    fireEvent.change(notes, { target: { value } });
    expect(ui.getByText('Add notes')).toBeDisabled();
  }
  fireEvent.change(notes, { target: { value: '<b>λ = 500 nm</b>' } });
  const preview = ui.getByRole('region', { name: 'Text preview' });
  expect(preview).toHaveTextContent('Lab-1.txt');
  expect(preview).toHaveTextContent('<b>λ = 500 nm</b>');
  expect(preview.querySelector('b')).toBeNull();
  expect(upload).not.toHaveBeenCalled();
});

it('requires confirmation for CSV and TSV, then sends labeled rows as text alongside native files', async () => {
  const onFilesAdded = vi.fn();
  const ui = render(<FileUpload onFilesAdded={onFilesAdded} />);
  const input = ui.getByLabelText('Add sources');
  const files = [
    new File(['\uFEFFName,Note\r\n"Red, blue","a ""quote""\nsecond line"\r\n'], 'colors.CSV'),
    new File(['hello'], 'native.txt'),
    new File(['Term\tValue\nλ\t=1+2'], 'waves.tsv'),
  ];
  fireEvent.change(input, { target: { files } });
  const confirm = await ui.findByText('Convert and upload');
  expect(ui.getByText(/Name: Red, blue/)).toHaveTextContent('Note: a "quote" second line');
  expect(ui.getByText(/Term: λ/)).toHaveTextContent('Value: =1+2');
  expect(upload).not.toHaveBeenCalled();
  fireEvent.click(ui.getByText('Cancel'));
  expect(upload).not.toHaveBeenCalled();
  upload.mockResolvedValueOnce({
    documents: ['colors.txt', 'native.txt', 'waves.txt'].map(filename => ({
      filename, document_id: filename, status: 'success' as const,
    })), successful: 3, failed: 0, total: 3, batch_id: 'mixed',
  });
  fireEvent.change(ui.getByLabelText('Add sources'), { target: { files } });
  fireEvent.click(await ui.findByText(confirm.textContent!));
  await waitFor(() => expect(onFilesAdded).toHaveBeenCalledOnce());
  const sent = upload.mock.calls[0][0];
  expect(sent.map(file => file.name)).toEqual(['colors.txt', 'native.txt', 'waves.txt']);
  expect(sent[0].type).toBe('text/plain');
  expect(await sent[0].text()).toContain('Row 2');
  expect(await sent[2].text()).toContain('Term: λ');
  expect(onFilesAdded.mock.calls[0][0][0]).toMatchObject({ type: 'TXT', name: 'colors.txt' });
});

it('keeps table and local validation errors by position while uploading valid siblings', async () => {
  const ui = render(<FileUpload onFilesAdded={vi.fn()} />);
  upload.mockResolvedValueOnce({
    documents: [{ filename: 'valid.txt', status: 'success', document_id: 'ok' }],
    successful: 1, failed: 0, total: 1, batch_id: 'mixed',
  });
  fireEvent.change(ui.getByLabelText('Add sources'), { target: { files: [
    new File(['A,B\n"unfinished,2'], 'bad.csv'),
    new File(['A,B\n1,2,3'], 'bad.csv'),
    new File([new Uint8Array([255])], 'bytes.tsv'),
    new File(['A,B\n1,\0'], 'binary.csv'),
    new File(['A,B\n1,2\n'.repeat(60000)], 'large.csv'),
    new File(['Label,Value\n' + 'x,2\n'.repeat(5000)], 'expanded.csv'),
    new File([], 'empty.txt'),
    new File(['x'], 'skip.xls'),
    new File(['good'], 'valid.txt'),
  ] } });
  expect(await ui.findByText('Ready')).toBeVisible();
  expect(upload.mock.calls[0][0].map(file => file.name)).toEqual(['valid.txt']);
  expect(ui.getAllByText('Failed')).toHaveLength(8);
  expect(ui.getByText(/quotes/i)).toBeVisible();
  expect(ui.getByText(/columns/i)).toBeVisible();
  expect(ui.getByText(/100,000/)).toBeVisible();
  fireEvent.click(ui.getByText('Dismiss results'));
  expect(ui.queryByText('Failed')).toBeNull();
});

it('keeps pasted notes after an indexing error and retries as a UTF-8 text document', async () => {
  upload.mockRejectedValueOnce(new Error('Index unavailable')).mockResolvedValueOnce({
    documents: [{ filename: 'Optics.txt', document_id: 'notes-id', status: 'success' }],
    successful: 1, failed: 0, total: 1, batch_id: 'notes',
  });
  const onFilesAdded = vi.fn();
  const ui = render(<FileUpload onFilesAdded={onFilesAdded} />);
  fireEvent.click(ui.getByText('Paste text'));
  fireEvent.change(ui.getByLabelText('Title'), { target: { value: 'Optics' } });
  expect(ui.getByText('Add notes')).toBeDisabled();
  fireEvent.change(ui.getByLabelText('Notes'), { target: { value: 'λ = 500 nm' } });
  fireEvent.click(ui.getByText('Add notes'));
  await waitFor(() => expect(ui.getByText('Add notes')).toBeEnabled());
  expect(ui.getByLabelText('Notes')).toHaveValue('λ = 500 nm');
  expect(onFilesAdded).not.toHaveBeenCalled();
  fireEvent.click(ui.getByText('Add notes'));
  await waitFor(() => expect(onFilesAdded).toHaveBeenCalledWith([
    expect.objectContaining({ id: 'notes-id', type: 'TXT', name: 'Optics.txt', content: 'zrsgPSA1MDAgbm0=' }),
  ]));
});

it('waits for indexing and uses server document IDs, including duplicate filenames', async () => {
  let finish!: (value: any) => void;
  upload.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const onFilesAdded = vi.fn();
  const { container } = render(<FileUpload onFilesAdded={onFilesAdded} />);
  fireEvent.change(container.querySelector('input[type=file]')!, {
    target: { files: [new File(['first'], 'notes.txt'), new File(['second'], 'notes.txt')] },
  });
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  expect(container).not.toHaveTextContent(/\d+%/);
  expect(container).toHaveTextContent('Uploading');
  expect(onFilesAdded).not.toHaveBeenCalled();
  expect(upload.mock.calls[0][0]).toHaveLength(2);
  await act(async () => finish({ documents: [
    { filename: 'notes.txt', document_id: 'server-a', status: 'success' },
    { filename: 'notes.txt', document_id: 'server-b', status: 'success' },
  ], successful: 2 }));
  await waitFor(() => expect(onFilesAdded).toHaveBeenCalledTimes(1));
  const files = onFilesAdded.mock.calls[0][0];
  expect(files.map((file: { id: string }) => file.id)).toEqual(['server-a', 'server-b']);
  expect(files.map((file: { content: string }) => atob(file.content))).toEqual(['first', 'second']);
});

it('does not add a document when backend indexing fails', async () => {
  upload.mockRejectedValueOnce(new Error('Upload failed'));
  const onFilesAdded = vi.fn();
  const { container, findByText } = render(<FileUpload onFilesAdded={onFilesAdded} />);
  fireEvent.change(container.querySelector('input[type=file]')!, {
    target: { files: [new File(['notes'], 'notes.txt')] },
  });
  expect(await findByText('Upload failed')).toBeInTheDocument();
  expect(onFilesAdded).not.toHaveBeenCalled();
});

it('stops an in-flight batch and resumes only files that never started', async () => {
  const files = Array.from({ length: 11 }, (_, i) => new File([String(i)], `${i}.txt`));
  upload.mockImplementationOnce((_files, _progress, signal) => new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason));
  })).mockResolvedValueOnce({ documents: [{ filename: '10.txt', status: 'success', document_id: 'last' }],
    successful: 1, failed: 0, total: 1, batch_id: 'last' });
  const added = vi.fn();
  const ui = render(<FileUpload onFilesAdded={added} />);
  fireEvent.change(ui.getByLabelText('Add sources'), { target: { files } });
  fireEvent.click(await ui.findByText('Stop upload'));
  expect(await ui.findByText('Not sent')).toBeVisible();
  expect(ui.getAllByText('Unconfirmed')).toHaveLength(10);
  expect(upload).toHaveBeenCalledOnce();
  web.mockResolvedValueOnce({ filename: 'Web - example.org - abc.txt', document_id: 'abc', status: 'success', size: 215 });
  fireEvent.click(ui.getByText('Web page'));
  fireEvent.change(ui.getByLabelText('Public HTTPS URL'), { target: { value: 'https://example.org' } });
  fireEvent.click(ui.getByText('Import page'));
  expect(await ui.findByText('Web - example.org - abc.txt')).toBeVisible();
  expect(ui.getByText('Not sent')).toBeVisible();
  fireEvent.click(ui.getByText('Send remaining (1)'));
  await waitFor(() => expect(added).toHaveBeenCalledTimes(2));
  expect(upload.mock.calls[1][0]).toEqual([files[10]]);
  expect(ui.getAllByText('Unconfirmed')).toHaveLength(10);
});

it('keeps successful and retained files separate from rejected siblings across batches', async () => {
  const files = Array.from({ length: 11 }, (_, i) => new File([String(i)], 'same.txt'));
  upload.mockResolvedValueOnce({
    documents: [
      { filename: 'same.txt', status: 'error', error: 'Invalid data' },
      { filename: 'same.txt', status: 'error', document_status: 'failed', document_id: 'retained', error: 'Indexing failed' },
      ...files.slice(2, 10).map((file, i) => ({
        filename: file.name, status: 'success' as const, document_id: `ready-${i}`,
      })),
    ], total: 10, successful: 8, failed: 2, batch_id: 'first',
  }).mockRejectedValueOnce(new Error('Upload unavailable'));
  const onFilesAdded = vi.fn();
  const ui = render(<FileUpload onFilesAdded={onFilesAdded} />);
  fireEvent.change(ui.getByLabelText('Add sources'), { target: { files } });
  await waitFor(() => expect(onFilesAdded).toHaveBeenCalledOnce());
  const added = onFilesAdded.mock.calls[0][0];
  expect(added).toHaveLength(9);
  expect(added[0]).toMatchObject({ id: 'retained', status: 'failed', content: btoa('1') });
  expect(added[1]).toMatchObject({ id: 'ready-0', status: 'ready', content: btoa('2') });
  expect(ui.getAllByText('Ready')).toHaveLength(8);
  expect(ui.getAllByText('Failed')).toHaveLength(3);
  expect(ui.getByText('Invalid data')).toBeVisible();
  expect(ui.getByText('Indexing failed')).toBeVisible();
  expect(ui.getByText('Upload unavailable')).toBeVisible();
});

it('uploads PNG and JPEG originals unchanged and preserves OCR coverage', async () => {
  const coverage = {
    unit_type: 'document', unit_count: 1, extracted_units: [0], unsupported_units: [], empty_units: [],
    limitations: ['OCR text was extracted from this image; verify accuracy against the original.'],
  };
  upload.mockResolvedValueOnce({
    documents: [
      { filename: 'scan.PNG', document_id: 'img-png', status: 'success', document_status: 'partial', coverage, source_version: 'v1' },
      { filename: 'photo.jpeg', document_id: 'img-jpg', status: 'success', document_status: 'partial', coverage, source_version: 'v1' },
    ], total: 2, successful: 2, failed: 0, batch_id: 'images',
  });
  const onFilesAdded = vi.fn();
  const ui = render(<FileUpload onFilesAdded={onFilesAdded} />);
  expect(ui.getByText(/PNG, JPG/)).toBeVisible();
  const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'scan.PNG', { type: 'image/png' });
  const jpg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'photo.jpeg', { type: 'image/jpeg' });
  fireEvent.change(ui.getByLabelText('Add sources'), { target: { files: [png, jpg] } });
  await waitFor(() => expect(onFilesAdded).toHaveBeenCalledWith([
    expect.objectContaining({ id: 'img-png', name: 'scan.PNG', type: 'PNG', status: 'partial', coverage, sourceVersion: 'v1' }),
    expect.objectContaining({ id: 'img-jpg', name: 'photo.jpeg', type: 'JPEG', status: 'partial', coverage, sourceVersion: 'v1' }),
  ]));
  expect(upload.mock.calls[0][0].map(file => file.name)).toEqual(['scan.PNG', 'photo.jpeg']);
  expect(ui.getAllByText('Partial')).toHaveLength(2);
});

it('discloses hosted processing and preserves index state, coverage and version', async () => {
  const coverage = { unit_type: 'page', unit_count: 2, extracted_units: [0] };
  upload.mockResolvedValueOnce({
    documents: [
      { filename: 'a.pdf', document_id: 'a', status: 'success', document_status: 'partial', coverage, source_version: 'v1' },
      { filename: 'b.pdf', document_id: 'b', status: 'success', document_status: 'processing' },
    ], successful: 2, failed: 0, total: 2, batch_id: 'ab',
  });
  const onFilesAdded = vi.fn();
  const ui = render(<FileUpload onFilesAdded={onFilesAdded} />);
  expect(ui.getByText(/Chat and study tools use server-side OpenRouter free models\. Your questions and selected source text are sent to OpenRouter for processing\./)).toBeVisible();
  fireEvent.change(ui.container.querySelector('input[type=file]')!, {
    target: { files: [new File(['first'], 'a.pdf'), new File(['second'], 'b.pdf')] },
  });
  await waitFor(() => expect(onFilesAdded).toHaveBeenCalledWith([
    expect.objectContaining({ id: 'a', status: 'partial', coverage, sourceVersion: 'v1' }),
    expect.objectContaining({ id: 'b', status: 'processing' }),
  ]));
  expect(ui.queryByText('Ready')).toBeNull();
});
