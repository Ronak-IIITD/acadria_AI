import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import PdfViewer from '../PdfViewer';
import { clearReaderData } from '../../lib/readerStorage';
import { getDocumentPreview } from '../../services/uploadService';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/build/pdf.mjs';

const { saveEdit, auth } = vi.hoisted(() => ({
  saveEdit: vi.fn(), auth: { isAuthenticated: true, isLoading: false },
}));
vi.mock('../../services/uploadService', () => ({ getDocumentPreview: vi.fn() }));
const pages = new Map<string, unknown[]>();
vi.mock('convex/react', async () => {
  const { useReducer } = await import('react');
  return {
    useConvexAuth: () => auth,
    useQuery: (_: string, scope: unknown) => pages.get(JSON.stringify(scope)) ?? [],
    useMutation: () => {
      const [, refresh] = useReducer(n => n + 1, 0);
      return {
        withOptimisticUpdate: (update: Function) => async (args: unknown) => {
          update({
            getQuery: (_: string, scope: unknown) => pages.get(JSON.stringify(scope)) ?? [],
            setQuery: (_: string, scope: unknown, value: unknown[]) => {
              pages.set(JSON.stringify(scope), value);
              refresh();
            },
          }, args);
          return saveEdit(args);
        },
      };
    },
  };
});
vi.mock('pdfjs-dist/build/pdf.mjs', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  TextLayer: class {
    constructor(private options: { container: HTMLElement; textContentSource: string }) {}
    async render() {
      const span = document.createElement('span');
      span.textContent = this.options.textContentSource;
      this.options.container.append(span);
    }
    cancel() {}
  },
  getDocument: vi.fn(() => ({ promise: Promise.resolve({ numPages: 0 }) })),
}));
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((pass, fail) => { resolve = pass; reject = fail; });
  return { promise, resolve, reject };
}

function page(width = 600) {
  return {
    userUnit: 1, streamTextContent: () => 'Sample text',
    getViewport: vi.fn(() => ({ width, height: 800 })),
    render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
  };
}

function loadDocument(getPage = vi.fn().mockResolvedValue(page()), numPages = 3) {
  const task = { promise: Promise.resolve({ numPages, getPage }), destroy: vi.fn().mockResolvedValue(undefined) };
  vi.mocked(getDocument).mockReturnValueOnce(task as any);
  return task;
}

const contexts = new WeakMap<HTMLCanvasElement, ReturnType<typeof context>>();
function context() {
  return {
    clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), scale: vi.fn(),
    fillRect: vi.fn(), strokeRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(),
    lineTo: vi.fn(), stroke: vi.fn(), fillText: vi.fn(), fillStyle: '',
  };
}
beforeEach(() => {
  auth.isAuthenticated = true;
  auth.isLoading = false;
  saveEdit.mockReset();
  pages.clear();
  vi.mocked(getDocument).mockReset().mockImplementation(() => ({
    promise: Promise.resolve({ numPages: 0 }), destroy: vi.fn().mockResolvedValue(undefined),
  }) as any);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) contexts.set(this, context());
    return contexts.get(this) as any;
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 600, height: 800, right: 600, bottom: 800, x: 0, y: 0, toJSON: () => ({}),
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
const file = { id: 'synthetic', name: 'Synthetic.pdf', type: 'PDF' as const, size: 8, content: btoa('%PDF-1.4') };

it('reads Unicode in indexed notes', () => {
  render(<PdfViewer file={{ ...file, type: 'TXT', content: 'zrsgPSA1MDAgbm0=' }}
    onClose={vi.fn()} onAskAboutSelection={vi.fn()} />);
  expect(screen.getByText('λ = 500 nm')).toBeVisible();
  expect(screen.queryByLabelText('Page number')).toBeNull();
  expect(screen.queryByLabelText('Zoom')).toBeNull();
});
const props = { file, onClose: () => {}, onAskAboutSelection: () => {} };
const scoped = { ...props, ownerId: 'student', sourceVersion: 'v1' };

async function selectPassage() {
  const range = document.createRange();
  range.selectNodeContents(await screen.findByText('Sample text'));
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  fireEvent(document, new Event('selectionchange'));
}

it('saves the selected PDF passage with authenticated, versioned page attribution', async () => {
  loadDocument();
  const response = deferred<Response>();
  const post = vi.fn(() => response.promise);
  vi.stubGlobal('fetch', post);
  vi.stubGlobal('Clerk', { session: { getToken: async () => 'test-token' } });
  render(<PdfViewer {...scoped} focusPage={2} />);
  await selectPassage();
  fireEvent.click(screen.getByText('Save note'));
  expect(screen.getByText('Saving note…')).toBeVisible();
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  const [url, options] = vi.mocked(fetch).mock.calls[0];
  expect(url).toMatch(/\/api\/library$/);
  expect(options).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer test-token' } });
  expect(JSON.parse(String(options?.body))).toMatchObject({
    kind: 'note', body: 'Sample text', sources: [{
      document_id: file.id, title: file.name, source_version: 'v1', page_index: 1, quote: 'Sample text',
    }],
  });
  response.resolve(Response.json({ id: 'note' }));
  expect(await screen.findByText('Note saved to Library.')).toBeVisible();
});

it('drops the card draft on owner change and hides library actions without an owner', async () => {
  loadDocument();
  loadDocument();
  const view = render(<PdfViewer {...scoped} />);
  await selectPassage();
  fireEvent.click(screen.getByText('Make card'));
  expect(screen.getByLabelText('Card question')).toBeVisible();
  view.rerender(<PdfViewer {...props} />);
  await selectPassage();
  expect(screen.getByText('Ask AI')).toBeVisible();
  expect(screen.queryByLabelText('Card question')).toBeNull();
  expect(screen.queryByText('Save note')).toBeNull();
  expect(screen.queryByText('Make card')).toBeNull();
});

it('rejects selections extending outside the PDF and clears the warning on a fresh selection', async () => {
  loadDocument();
  render(<><PdfViewer {...scoped} /><p>Other content</p></>);
  await selectPassage();
  window.getSelection()!.extend(screen.getByText('Other content'), 1);
  fireEvent(document, new Event('selectionchange'));
  fireEvent.click(screen.getByText('Make card'));
  expect(screen.getByRole('alert')).toHaveTextContent('Select text within one PDF page.');
  await selectPassage();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('keeps a card draft after auth failure and retries without sending a placeholder version', async () => {
  loadDocument();
  vi.stubGlobal('Clerk', undefined);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ id: 'deck' })));
  render(<PdfViewer {...scoped} sourceVersion="original" focusPage={2} />);
  await selectPassage();
  fireEvent.click(screen.getByText('Make card'));
  const question = screen.getByLabelText('Card question');
  expect(screen.getByText('Save card')).toBeDisabled();
  fireEvent.change(question, { target: { value: 'What is the example?' } });
  fireEvent.click(screen.getByText('Save card'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/sign in again/i);
  expect(fetch).not.toHaveBeenCalled();
  expect(question).toHaveValue('What is the example?');
  vi.stubGlobal('Clerk', { session: { getToken: async () => 'test-token' } });
  fireEvent.click(screen.getByText('Save card'));
  expect(await screen.findByText('Card saved to Library.')).toBeVisible();
  const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  expect(payload.kind).toBe('cards');
  expect(payload.sources).toEqual([{ document_id: file.id, title: file.name, page_index: 1, quote: 'Sample text' }]);
  expect(payload.data.cards).toEqual([{ front: 'What is the example?', back: 'Sample text', sourceIndexes: [0] }]);
});

it('keeps reading and bookmarks usable when annotation sync drops mid-edit', async () => {
  loadDocument();
  const { rerender } = render(<PdfViewer {...scoped} />);
  fireEvent.click(await screen.findByTitle('Highlight'));
  expect(screen.getByTitle('Highlight')).toHaveAttribute('aria-pressed', 'true');
  auth.isAuthenticated = false;
  rerender(<PdfViewer {...scoped} />);
  expect(screen.getByRole('alert')).toHaveTextContent(/annotation sync is unavailable/i);
  for (const title of ['Draw', 'Highlight', 'Text', 'Eraser', 'Clear']) {
    expect(screen.getByTitle(title)).toBeDisabled();
  }
  expect(screen.getByTitle('Select')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('Highlight color')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Bookmark page' })).toBeEnabled();
  expect(screen.getByTitle('Next (→)')).toBeEnabled();
  expect(saveEdit).not.toHaveBeenCalled();
});

function mockFullscreen(enabled = true) {
  let active: Element | null = null;
  function change(element: Element | null) {
    active = element;
    fireEvent(document, new Event('fullscreenchange'));
  }
  const request = vi.fn(async function (this: Element) { change(this); });
  const exit = vi.fn(async () => change(null));
  Object.defineProperties(document, {
    fullscreenEnabled: { configurable: true, value: enabled },
    fullscreenElement: { configurable: true, get: () => active },
    exitFullscreen: { configurable: true, value: exit },
  });
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: request });
  onTestFinished(() => {
    for (const key of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen']) Reflect.deleteProperty(document, key);
    Reflect.deleteProperty(HTMLElement.prototype, 'requestFullscreen');
  });
  return { change, request, exit };
}

it('toggles only the PDF reader and follows native fullscreen changes including Escape', async () => {
  const { change, exit } = mockFullscreen();
  loadDocument();
  const { container } = render(<PdfViewer {...props} />);
  const button = await screen.findByRole('button', { name: 'Fullscreen', pressed: false });
  change(document.body);
  expect(button).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(button);
  expect(document.fullscreenElement).toBe(container.querySelector('.workspace-reader'));
  expect(button).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByTitle('Next (→)'));
  change(null);
  expect(button).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByLabelText('Page number')).toHaveValue(2);
  fireEvent.click(button);
  fireEvent.click(button);
  expect(exit).toHaveBeenCalledTimes(1);
  expect(button).toHaveAttribute('aria-pressed', 'false');
});

it.each(['unsupported', 'blocked'])('disables fullscreen when %s', async reason => {
  if (reason === 'blocked') mockFullscreen(false);
  loadDocument();
  render(<PdfViewer {...props} isInline />);
  expect(await screen.findByRole('button', { name: /fullscreen unavailable/i })).toBeDisabled();
});

it('announces rejected fullscreen changes and allows retry', async () => {
  const { request, exit, change } = mockFullscreen();
  request.mockRejectedValueOnce(new Error('Denied'));
  exit.mockRejectedValueOnce(new Error('Denied'));
  loadDocument();
  render(<PdfViewer {...props} isInline />);
  const button = await screen.findByRole('button', { name: 'Fullscreen' });
  fireEvent.click(button);
  expect(await screen.findByText(/could not enter fullscreen/i)).toBeVisible();
  expect(button).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(button);
  expect(screen.queryByText(/could not enter fullscreen/i)).toBeNull();
  fireEvent.click(button);
  expect(await screen.findByText(/could not exit fullscreen/i)).toBeVisible();
  expect(button).toHaveAttribute('aria-pressed', 'true');
  change(null);
  expect(screen.queryByText(/could not exit fullscreen/i)).toBeNull();
});

it('finds a quoted caption, seeks local media and releases it when the source version changes', () => {
  const transcript = { ...file, name: 'Lab.transcript.txt', type: 'TXT' as const,
    content: btoa('[00:00:00.000] Intro\n[00:01:02.500] Willow mass 3.20 g') };
  const revoke = vi.fn();
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:lab', revokeObjectURL: revoke });
  const view = render(<PdfViewer {...scoped} file={transcript} focusQuote="Willow mass 3.20 g" />);
  expect(screen.getByText('Willow mass 3.20 g').closest('li')).toHaveAttribute('aria-current', 'true');
  fireEvent.change(screen.getByLabelText('Search transcript'), { target: { value: 'WILLOW' } });
  expect(screen.queryByText('Intro')).toBeNull();
  fireEvent.change(screen.getByLabelText('Local recording'), { target: { files: [new File(['x'], 'lab.wav', { type: 'audio/wav' })] } });
  const player = view.container.querySelector('video')!;
  Object.defineProperty(player, 'duration', { value: 80 });
  fireEvent.loadedMetadata(player);
  expect(player.currentTime).toBe(62.5);
  fireEvent.change(screen.getByLabelText('Search transcript'), { target: { value: '' } });
  fireEvent.click(screen.getByText('00:00:00.000'));
  expect(player.currentTime).toBe(0);
  view.rerender(<PdfViewer {...scoped} file={transcript} sourceVersion="v2" />);
  expect(revoke).toHaveBeenCalledWith('blob:lab');
  expect(view.container.querySelector('video')).toBeNull();
});

function mockStorage() {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    get length() { return data.size; },
    key: (index: number) => [...data.keys()][index],
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  });
  return data;
}

it('restores pages and keyboard bookmarks only for the same owner, document and version', async () => {
  const data = mockStorage();
  loadDocument();
  const { unmount } = render(<PdfViewer {...scoped} />);
  await screen.findByText('Sample text');
  fireEvent.click(screen.getByTitle('Next (→)'));
  fireEvent.keyDown(screen.getByRole('region'), { key: 'b' });
  expect(screen.getByLabelText('Bookmark page')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByTitle('Next (→)'));
  unmount();
  expect([...data.values()].map(value => JSON.parse(value))).toEqual([{ page: 3, bookmarks: [2] }]);
  loadDocument();
  const { rerender } = render(<PdfViewer {...scoped} />);
  await screen.findByText('Sample text');
  expect(screen.getByLabelText('Page number')).toHaveValue(3);
  fireEvent.change(screen.getByLabelText('Bookmarks'), { target: { value: '2' } });
  expect(screen.getByLabelText('Page number')).toHaveValue(2);
  fireEvent.click(screen.getByLabelText('Bookmark page'));
  expect(screen.getByLabelText('Bookmarks')).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Bookmark page'));
  for (const changes of [{ ownerId: 'student:2' }, { sourceVersion: 'v2' }, { file: { ...file, id: 'synthetic:2' } }]) {
    loadDocument();
    rerender(<PdfViewer {...scoped} {...changes} />);
    await screen.findByText('Sample text');
    expect(screen.getByLabelText('Page number')).toHaveValue(1);
    expect(screen.getByLabelText('Bookmarks')).toBeDisabled();
  }
  loadDocument();
  rerender(<PdfViewer {...scoped} focusPage={1} />);
  await screen.findByText('Sample text');
  expect(screen.getByLabelText('Page number')).toHaveValue(1);
  expect(screen.getByLabelText('Bookmarks')).toBeEnabled();
  clearReaderData('student', file.id);
  expect(data.size).toBe(2);
  clearReaderData('student');
  expect(data.size).toBe(1);
  clearReaderData('student:2');
  expect(data.size).toBe(0);
});

it('rejects invalid stored positions and filters bookmarks to available pages', async () => {
  const data = mockStorage();
  loadDocument();
  const { unmount } = render(<PdfViewer {...scoped} />);
  await screen.findByText('Sample text');
  unmount();
  expect(data.size).toBe(1);
  data.set([...data.keys()][0], JSON.stringify({ page: -3, bookmarks: [-1, 2, 2, 4, '3'] }));
  loadDocument();
  render(<PdfViewer {...scoped} />);
  await screen.findByText('Sample text');
  expect(screen.getByLabelText('Page number')).toHaveValue(1);
  expect(screen.getByLabelText('Bookmarks').querySelectorAll('option')).toHaveLength(2);
});

it('keeps unowned bookmarks in the current session and handles restricted storage', async () => {
  const data = mockStorage();
  loadDocument();
  const { rerender } = render(<PdfViewer {...props} />);
  await screen.findByText('Sample text');
  fireEvent.click(screen.getByLabelText('Bookmark page'));
  expect(screen.getByLabelText('Bookmarks')).toBeEnabled();
  expect(data.size).toBe(0);
  const deny = () => { throw new Error('Blocked'); };
  vi.stubGlobal('localStorage', { getItem: deny, setItem: deny });
  loadDocument();
  rerender(<PdfViewer {...scoped} />);
  await screen.findByText('Sample text');
  expect(screen.getByLabelText('Bookmarks')).toBeDisabled();
  expect(screen.getByText(/only until you close/i)).toBeVisible();
});

function loadTextPages(...texts: string[]) {
  loadDocument(vi.fn(async (number: number) => ({
    ...page(), streamTextContent: () => texts[number - 1],
    getTextContent: async () => ({ items: [{ str: texts[number - 1] }] }),
  })), texts.length);
}

it.each(['TXT', 'DOCX'] as const)('marks a unique %s excerpt and offers manual search for a repeated one', async type => {
  const text = 'First line.\nA [literal] excerpt.\nLast line.';
  if (type === 'DOCX') vi.mocked(getDocumentPreview).mockResolvedValueOnce(text);
  const source = { ...file, type, name: `Notes.${type}`, content: btoa(text) };
  const view = render(<PdfViewer {...props} file={source} focusQuote="A [literal] excerpt." />);
  const mark = await screen.findByText('A [literal] excerpt.', { selector: 'mark' });
  expect(mark.parentElement).toHaveTextContent('First line. A [literal] excerpt. Last line.');
  view.rerender(<PdfViewer {...props} file={source} focusQuote="line." />);
  expect(await screen.findByText(/multiple matches/i)).toBeVisible();
  expect(view.container.querySelector('mark')).toBeNull();
  fireEvent.click(screen.getByLabelText('Search document'));
  expect(await screen.findByText('1 of 2')).toBeVisible();
  fireEvent.click(screen.getByLabelText('Next match'));
  expect(screen.getByText('2 of 2')).toBeVisible();
  expect(view.container.querySelector('mark')?.nextSibling?.textContent ?? '').toBe('');
});

it('locates a unique pageless PDF citation, leaving ambiguous results for manual search', async () => {
  loadTextPages('Introduction', 'Trees grow', 'Trees lose leaves');
  const view = render(<PdfViewer {...props} focusQuote="Trees lose leaves" />);
  await screen.findByText('1 of 1');
  expect(screen.getByLabelText('Page number')).toHaveValue(3);
  await waitFor(() => expect(view.container.querySelector('mark')).toHaveTextContent('Trees lose leaves'));
  view.rerender(<PdfViewer {...props} focusQuote="Trees" />);
  expect(await screen.findByText(/multiple matches/i)).toBeVisible();
  expect(screen.getByLabelText('Page number')).toHaveValue(3);
  expect(screen.getByLabelText('Find in PDF')).toHaveValue('Trees');
  fireEvent.click(screen.getByLabelText('Search PDF'));
  await screen.findByText('1 of 2');
  expect(screen.getByLabelText('Page number')).toHaveValue(2);
});

it('skips automatic PDF scans for explicit locations and large documents', async () => {
  const getTextContent = vi.fn(async () => ({ items: [{ str: 'Sample text' }] }));
  loadDocument(vi.fn().mockResolvedValue({ ...page(), getTextContent }), 400);
  const view = render(<PdfViewer {...props} focusPage={3} focusQuote="Sample text" />);
  await screen.findByText('Sample text');
  expect(screen.getByLabelText('Page number')).toHaveValue(3);
  expect(screen.getByLabelText('Find in PDF')).toHaveValue('');
  view.rerender(<PdfViewer {...props} focusQuote="Sample text" />);
  expect(screen.getByLabelText('Find in PDF')).toHaveValue('Sample text');
  expect(screen.getByText(/search manually/i)).toBeVisible();
  expect(getTextContent).not.toHaveBeenCalled();
});

it('cancels a pending quote lookup when the reader changes page', async () => {
  const pending = deferred<{ items: { str: string }[] }>();
  const getTextContent = vi.fn(() => pending.promise);
  loadDocument(vi.fn().mockResolvedValue({ ...page(), getTextContent }), 2);
  render(<PdfViewer {...props} focusQuote="sample" />);
  await waitFor(() => expect(getTextContent).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByTitle('Next (→)'));
  await act(async () => pending.resolve({ items: [{ str: 'Sample text' }] }));
  expect(getTextContent).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Page number')).toHaveValue(2);
});

it('searches literal text across pages, wraps in both directions and never persists text', async () => {
  const data = mockStorage();
  loadTextPages('Introduction', 'Delta [x] delta [x]', 'DELTA [x]');
  const { container } = render(<PdfViewer {...scoped} />);
  await screen.findByText('Introduction');
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value: 'delta [x]' } });
  fireEvent.click(screen.getByLabelText('Search PDF'));
  await screen.findByText('1 of 3');
  expect(screen.getByLabelText('Page number')).toHaveValue(2);
  await waitFor(() => expect(container.querySelector('.pdf-text-layer [data-search-hit]')).toBeTruthy());
  fireEvent.click(screen.getByLabelText('Previous match'));
  expect(screen.getByLabelText('Page number')).toHaveValue(3);
  fireEvent.click(screen.getByLabelText('Next match'));
  expect(screen.getByLabelText('Page number')).toHaveValue(2);
  fireEvent.click(screen.getByLabelText('Next match'));
  expect(screen.getByText('2 of 3')).toBeVisible();
  expect(JSON.stringify([...data])).not.toMatch(/delta|introduction/i);
  fireEvent.change(input, { target: { value: 'missing' } });
  fireEvent.click(screen.getByLabelText('Search PDF'));
  expect(await screen.findByText('No matches')).toBeVisible();
});

it('ignores late search results when a citation arrives', async () => {
  const pending = deferred<{ items: { str: string }[] }>();
  const getTextContent = vi.fn(() => pending.promise);
  loadDocument(vi.fn().mockResolvedValue({ ...page(), getTextContent }));
  const { rerender } = render(<PdfViewer {...props} />);
  await screen.findByText('Sample text');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'sample' } });
  fireEvent.click(screen.getByLabelText('Search PDF'));
  await waitFor(() => expect(getTextContent).toHaveBeenCalled());
  rerender(<PdfViewer {...props} focusPage={3} />);
  await act(async () => pending.resolve({ items: [{ str: 'sample' }] }));
  expect(screen.getByLabelText('Page number')).toHaveValue(3);
  expect(getTextContent).toHaveBeenCalledTimes(1);
});

it('reads with a local voice only and stops on request, page change and unmount', async () => {
  const local = { localService: true, lang: 'en-US' };
  const synth = { getVoices: () => [{ localService: false }, local], speak: vi.fn(), cancel: vi.fn() };
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  loadTextPages('First page', 'Second page');
  const { unmount } = render(<PdfViewer {...props} />);
  await screen.findByText('First page');
  async function start(text: string) {
    fireEvent.click(screen.getByLabelText('Read page aloud'));
    await waitFor(() => expect(synth.speak).toHaveBeenLastCalledWith(expect.objectContaining({ text, voice: local })));
    synth.speak.mockClear();
  }
  await start('First page');
  fireEvent.click(screen.getByLabelText('Stop reading'));
  expect(synth.cancel).toHaveBeenCalledTimes(1);
  await start('First page');
  fireEvent.click(screen.getByTitle('Next (→)'));
  expect(synth.cancel).toHaveBeenCalledTimes(2);
  await start('Second page');
  unmount();
  expect(synth.cancel).toHaveBeenCalledTimes(3);
});

it('does not send page text to a remote voice', async () => {
  const speak = vi.fn();
  vi.stubGlobal('speechSynthesis', { getVoices: () => [{ localService: false }], speak });
  vi.stubGlobal('SpeechSynthesisUtterance', class {});
  loadTextPages('Private page');
  render(<PdfViewer {...props} />);
  await screen.findByText('Private page');
  fireEvent.click(screen.getByLabelText('Read page aloud'));
  expect(await screen.findByText(/local voice/i)).toBeVisible();
  expect(speak).not.toHaveBeenCalled();
});

it('stops before the next chunk if the local voice is no longer available', async () => {
  const local = { localService: true, lang: 'en-US' };
  const synth = { getVoices: () => [local], speak: vi.fn(), cancel: vi.fn() };
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  loadTextPages('Private sentence. '.repeat(30));
  render(<PdfViewer {...props} />);
  fireEvent.click(await screen.findByLabelText('Read page aloud'));
  await waitFor(() => expect(synth.speak).toHaveBeenCalledOnce());
  synth.getVoices = () => [{ localService: false, lang: 'en-US' }];
  act(() => synth.speak.mock.calls[0][0].onend());
  expect(synth.speak).toHaveBeenCalledOnce();
  expect(screen.getByText(/local voice/i)).toBeVisible();
  expect(screen.getByLabelText('Read page aloud')).toBeEnabled();
});

it('configures a locally bundled worker before opening PDF bytes', async () => {
  render(<PdfViewer file={file} onClose={() => {}} onAskAboutSelection={() => {}} />);
  await waitFor(() => expect(getDocument).toHaveBeenCalled());
  expect(GlobalWorkerOptions.workerSrc).toContain('pdf.worker');
  expect(GlobalWorkerOptions.workerSrc).not.toMatch(/^https?:/);
});

it('announces a failed PDF instead of leaving a blank reader', async () => {
  vi.mocked(getDocument).mockReturnValueOnce({ promise: Promise.reject(new Error('Synthetic PDF error')), destroy: vi.fn().mockResolvedValue(undefined) } as any);
  render(<PdfViewer file={file} onClose={() => {}} onAskAboutSelection={() => {}} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not open this PDF');
});

it('clears PDF errors when the same reader switches to text', async () => {
  vi.mocked(getDocument).mockReturnValueOnce({ promise: Promise.reject(new Error('Synthetic PDF error')), destroy: vi.fn().mockResolvedValue(undefined) } as any);
  const { rerender } = render(<PdfViewer file={file} onClose={() => {}} onAskAboutSelection={() => {}} />);
  await screen.findByRole('alert');
  rerender(<PdfViewer file={{ ...file, id: 'text', type: 'TXT', content: btoa('Synthetic notes') }} onClose={() => {}} onAskAboutSelection={() => {}} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByText('Synthetic notes')).toBeInTheDocument();
});

it('ignores an old PDF failure after switching to text', async () => {
  let reject!: (reason: Error) => void;
  vi.mocked(getDocument).mockReturnValueOnce({ promise: new Promise((_, fail) => { reject = fail; }), destroy: vi.fn().mockResolvedValue(undefined) } as any);
  const { rerender } = render(<PdfViewer file={file} onClose={() => {}} onAskAboutSelection={() => {}} />);
  await waitFor(() => expect(getDocument).toHaveBeenCalled());
  expect(screen.getByRole('status')).toHaveTextContent('Opening PDF');
  rerender(<PdfViewer file={{ ...file, id: 'text', type: 'TXT', content: btoa('Synthetic notes') }} onClose={() => {}} onAskAboutSelection={() => {}} />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  reject(new Error('Old synthetic request'));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('disposes a pending loading task once when the reader closes', async () => {
  const pending = deferred<any>();
  const destroy = vi.fn().mockResolvedValue(undefined);
  vi.mocked(getDocument).mockReturnValueOnce({ promise: pending.promise, destroy } as any);
  const { unmount } = render(<PdfViewer {...props} />);
  await waitFor(() => expect(getDocument).toHaveBeenCalled());
  unmount();
  expect(destroy).toHaveBeenCalledTimes(1);
  await act(async () => { pending.resolve({ numPages: 3, getPage: vi.fn() }); });
  expect(destroy).toHaveBeenCalledTimes(1);
});

it('does not start loading after closing before the PDF module import resolves', async () => {
  const { unmount } = render(<PdfViewer {...props} />);
  unmount();
  await act(async () => {});
  expect(getDocument).not.toHaveBeenCalled();
});

it('does not reuse a destroyed document when the same file returns to earlier content', async () => {
  const getPage = vi.fn().mockResolvedValue(page());
  const first = loadDocument(getPage);
  const { rerender } = render(<PdfViewer {...props} />);
  await waitFor(() => expect(getPage).toHaveBeenCalledTimes(1));
  const pending = deferred<any>();
  const destroy = vi.fn().mockResolvedValue(undefined);
  vi.mocked(getDocument).mockReturnValueOnce({ promise: pending.promise, destroy } as any);
  rerender(<PdfViewer {...props} file={{ ...file, content: btoa('replacement') }} />);
  await waitFor(() => expect(getDocument).toHaveBeenCalledTimes(2));
  expect(first.destroy).toHaveBeenCalledTimes(1);
  vi.mocked(getDocument).mockReturnValueOnce({
    promise: new Promise(() => {}), destroy: vi.fn().mockResolvedValue(undefined),
  } as any);
  rerender(<PdfViewer {...props} />);
  expect(screen.getByRole('status')).toHaveTextContent('Opening PDF');
  await waitFor(() => expect(getDocument).toHaveBeenCalledTimes(3));
  expect(getPage).toHaveBeenCalledTimes(1);
  expect(destroy).toHaveBeenCalledTimes(1);
});

it('preserves an equivalent file session and resets a different file session', async () => {
  const first = loadDocument();
  const { rerender } = render(<PdfViewer {...props} />);
  await waitFor(() => expect(screen.getByLabelText('Page number')).toHaveValue(1));
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  fireEvent.change(screen.getByLabelText('Page number'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Zoom'), { target: { value: '200' } });
  fireEvent.click(screen.getByTitle('Draw'));
  rerender(<PdfViewer {...props} file={{ ...file }} />);
  expect(getDocument).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Page number')).toHaveValue(2);
  expect(screen.getByLabelText('Zoom')).toHaveValue('200');
  loadDocument();
  rerender(<PdfViewer {...props} file={{ ...file, id: 'other' }} />);
  expect(screen.getByLabelText('Page number')).toHaveValue(1);
  expect(screen.getByLabelText('Zoom')).toHaveValue('fit');
  expect(screen.getByTitle('Select')).toHaveAttribute('aria-pressed', 'true');
  expect(first.destroy).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(getDocument).toHaveBeenCalledTimes(2));
});

it('ignores stale getPage completion before it can touch the canvases', async () => {
  const old = deferred<ReturnType<typeof page>>();
  const newer = page(700);
  const getPage = vi.fn().mockImplementation((number: number) => number === 1 ? old.promise : Promise.resolve(newer));
  loadDocument(getPage);
  const { container } = render(<PdfViewer {...props} />);
  await waitFor(() => expect(getPage).toHaveBeenCalledWith(1));
  fireEvent.change(screen.getByLabelText('Page number'), { target: { value: '2' } });
  await waitFor(() => expect(newer.render).toHaveBeenCalledTimes(1));
  const oldPage = page(400);
  await act(async () => { old.resolve(oldPage); });
  expect(oldPage.render).not.toHaveBeenCalled();
  expect(container.querySelector('canvas')?.style.width).toBe('700px');
});

it.each(['unmount', 'file switch'])('ignores stale getPage rejection after %s', async (cleanupMode) => {
  const pending = deferred<ReturnType<typeof page>>();
  const getPage = vi.fn().mockReturnValue(pending.promise);
  loadDocument(getPage);
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { unmount, rerender } = render(<PdfViewer {...props} />);
  await waitFor(() => expect(getPage).toHaveBeenCalledWith(1));
  if (cleanupMode === 'unmount') unmount();
  else rerender(<PdfViewer {...props} file={{ ...file, id: 'text', type: 'TXT', content: btoa('Notes') }} />);
  await act(async () => { pending.reject(new Error('Document destroyed')); });
  expect(error).not.toHaveBeenCalled();
});

it('cancels the active render on navigation and unmount without logging cancellation', async () => {
  const pending = deferred<void>();
  const cancel = vi.fn(() => pending.reject(Object.assign(new Error('cancelled'), { name: 'RenderingCancelledException' })));
  const first = page();
  first.render.mockReturnValue({ promise: pending.promise, cancel });
  const second = page();
  loadDocument(vi.fn().mockResolvedValueOnce(first).mockResolvedValue(second));
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { unmount } = render(<PdfViewer {...props} />);
  await waitFor(() => expect(first.render).toHaveBeenCalled());
  fireEvent.change(screen.getByLabelText('Page number'), { target: { value: '2' } });
  await waitFor(() => expect(second.render).toHaveBeenCalled());
  expect(cancel).toHaveBeenCalledTimes(1);
  unmount();
  expect(second.render.mock.results[0].value.cancel).toHaveBeenCalledTimes(1);
  expect(error).not.toHaveBeenCalled();
});

it('keeps real rendering failures visible in the error log', async () => {
  const failure = new Error('Synthetic render failure');
  const current = page();
  current.render.mockImplementation(() => { throw failure; });
  loadDocument(vi.fn().mockResolvedValue(current));
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<PdfViewer {...props} />);
  await waitFor(() => expect(error).toHaveBeenCalledWith('Error rendering page:', failure));
});

it('validates citation pages, clamps to bounds and retains manual navigation until the target changes', async () => {
  const getPage = vi.fn().mockResolvedValue(page());
  loadDocument(getPage);
  const { rerender } = render(<PdfViewer {...props} focusPage={99} />);
  await waitFor(() => expect(getPage).toHaveBeenCalledWith(3));
  expect(getPage).not.toHaveBeenCalledWith(99);
  fireEvent.change(screen.getByLabelText('Page number'), { target: { value: '2' } });
  rerender(<PdfViewer {...props} file={{ ...file }} focusPage={99} />);
  expect(screen.getByLabelText('Page number')).toHaveValue(2);
  rerender(<PdfViewer {...props} focusPage={1} />);
  expect(screen.getByLabelText('Page number')).toHaveValue(1);
  rerender(<PdfViewer {...props} focusPage={NaN} />);
  expect(screen.getByLabelText('Page number')).toHaveValue(1);
  rerender(<PdfViewer {...props} focusPage={1.5} />);
  expect(screen.getByLabelText('Page number')).toHaveValue(1);
  await act(async () => {});
});

it('disables both navigation directions before a document has pages', () => {
  render(<PdfViewer {...props} />);
  for (const title of ['Previous (←)', 'Next (→)', 'Previous', 'Next']) {
    expect(screen.getByTitle(title)).toBeDisabled();
  }
});

it('allows direct page entry in the compact controls and keeps navigation in sync', async () => {
  loadTextPages('One', 'Two', 'Three');
  render(<PdfViewer {...props} />);
  await screen.findByText('One');
  const compact = screen.getByLabelText('Go to page');
  fireEvent.change(compact, { target: { value: '3' } });
  await screen.findByText('Three');
  expect(screen.getByLabelText('Page number')).toHaveValue(3);
  expect(screen.getByTitle('Next')).toBeDisabled();
  fireEvent.click(screen.getByTitle('Previous'));
  expect(compact).toHaveValue(2);
  await screen.findByText('Two');
});

it('repaints highlights on opacity changes without rendering the base PDF again', async () => {
  const current = page();
  loadDocument(vi.fn().mockResolvedValue(current));
  const { container } = render(<PdfViewer {...props} />);
  await waitFor(() => expect(current.render).toHaveBeenCalled());
  fireEvent.click(screen.getByTitle('Highlight'));
  const canvas = container.querySelectorAll('canvas')[1];
  fireEvent.mouseDown(canvas, { clientX: 60, clientY: 80 });
  fireEvent.mouseMove(canvas, { clientX: 120, clientY: 160 });
  fireEvent.mouseUp(canvas);
  const ctx = contexts.get(canvas)!;
  ctx.fillRect.mockClear();
  fireEvent.change(screen.getByRole('slider'), { target: { value: '70' } });
  expect(ctx.fillRect).toHaveBeenCalled();
  await act(async () => {});
  expect(ctx.fillStyle).toMatch(/0\.7\)$/);
  expect(current.render).toHaveBeenCalledTimes(1);
});

it('keeps citation geometry normalized at high DPR and repaints a new region independently', async () => {
  vi.stubGlobal('devicePixelRatio', 2);
  const current = page();
  loadDocument(vi.fn().mockResolvedValue(current));
  const focusRegion = { bbox: [10, 20, 30, 40], pageSize: [100, 100] } as const;
  const { container, rerender } = render(<PdfViewer {...props} focusPage={2}
    focusRegion={{ bbox: [...focusRegion.bbox], pageSize: [...focusRegion.pageSize] }} />);
  await waitFor(() => expect(current.render).toHaveBeenCalled());
  const [base, overlay] = container.querySelectorAll('canvas');
  expect(base.width).toBe(1200);
  await waitFor(() => expect(overlay.width).toBe(1200));
  const ctx = contexts.get(overlay)!;
  expect(ctx.scale).toHaveBeenCalledWith(2, 2);
  expect(ctx.fillRect).toHaveBeenCalledWith(60, 160, 120, 160);
  ctx.fillRect.mockClear();
  rerender(<PdfViewer {...props} focusPage={2}
    focusRegion={{ bbox: [20, 30, 40, 50], pageSize: [100, 100] }} />);
  expect(ctx.fillRect).toHaveBeenCalledWith(120, 240, 120, 160);
  expect(current.render).toHaveBeenCalledTimes(1);
});

it('handles page and zoom shortcuts only on the focused document', async () => {
  loadDocument();
  render(<PdfViewer {...props} />);
  await screen.findByText('Sample text');
  const pane = screen.getByLabelText(`Document: ${file.name}`);
  const zoom = screen.getByLabelText('Zoom');
  const pageNumber = screen.getByLabelText('Page number');
  fireEvent.keyDown(pageNumber, { key: 'ArrowRight' });
  expect(pageNumber).toHaveValue(1);
  fireEvent.keyDown(pane, { key: 'ArrowRight' });
  expect(pageNumber).toHaveValue(2);
  fireEvent.keyDown(pane, { key: 'ArrowLeft' });
  expect(pageNumber).toHaveValue(1);
  fireEvent.keyDown(pane, { key: '+', shiftKey: true });
  expect(zoom).toHaveValue('125');
  fireEvent.keyDown(pane, { key: '-' });
  expect(zoom).toHaveValue('100');
  fireEvent.keyDown(pane, { key: '0' });
  expect(zoom).toHaveValue('fit');
  await screen.findByText('Sample text');
});

it('rotates all layers together and saves pen and text boxes in page coordinates', async () => {
  loadDocument();
  const { container } = render(<PdfViewer {...props} />);
  const text = await screen.findByText('Sample text');
  const pane = screen.getByLabelText(`Document: ${file.name}`);
  fireEvent.keyDown(pane, { key: 'r', ctrlKey: true });
  expect(screen.getByText('0°')).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('Rotate clockwise'));
  const layers = screen.getByLabelText('PDF page 1').parentElement!;
  const overlay = screen.getByLabelText('Page annotations');
  expect(layers).toContainElement(overlay);
  expect(layers).toContainElement(text);
  expect(layers).toHaveStyle({ transform: 'rotate(90deg)' });
  expect(layers.parentElement).toHaveStyle({ width: '800px', height: '600px' });
  const selection = {
    anchorNode: text, rangeCount: 1, toString: () => 'Sample', removeAllRanges: vi.fn(),
    getRangeAt: () => ({ getClientRects: () => [{ left: 150, top: 400, width: 75, height: 200 }] }),
  };
  vi.spyOn(window, 'getSelection').mockReturnValue(selection as any);
  fireEvent(document, new Event('selectionchange'));
  fireEvent.click(screen.getByText('Highlight'));
  expect(saveEdit.mock.calls[0][0].add.geometry.rects).toEqual([
    { position: { x: 0.5, y: 0.625 }, width: 0.25, height: 0.125 },
  ]);
  fireEvent.click(screen.getByTitle('Draw'));
  fireEvent.mouseDown(overlay, { clientX: 150, clientY: 400 });
  fireEvent.mouseMove(overlay, { clientX: 300, clientY: 600 });
  fireEvent.mouseUp(overlay);
  expect(saveEdit.mock.calls[1][0].add.geometry.points).toEqual([{ x: .5, y: .75 }, { x: .75, y: .5 }]);
  fireEvent.keyDown(pane, { key: 'r' });
  expect(screen.getByText('180°')).toBeInTheDocument();
  fireEvent.keyDown(pane, { key: 'R', shiftKey: true });
  fireEvent.click(screen.getByLabelText('Rotate counterclockwise'));
  expect(container).toContainElement(screen.getByText('0°'));
  await waitFor(() => expect(screen.queryByText('Saving annotations…')).toBeNull());
});

it('fits the rotated width and adds rotation to intrinsic thumbnail orientation', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: ResizeObserverCallback) {}
    observe() { this.callback([{ contentRect: { width: 416 } }] as ResizeObserverEntry[], this as any); }
    disconnect() {}
  });
  const current = { ...page(), rotate: 90 };
  loadDocument(vi.fn().mockResolvedValue(current));
  render(<PdfViewer {...props} />);
  await screen.findByText('Sample text');
  fireEvent.click(screen.getByLabelText('Rotate clockwise'));
  await waitFor(() => expect(current.getViewport).toHaveBeenCalledWith({ scale: .5 }));
  fireEvent.click(screen.getByRole('button', { name: 'Page thumbnails' }));
  await waitFor(() => expect(current.getViewport).toHaveBeenCalledWith({ scale: 88 / 600, rotation: 180 }));
});

it('keeps all batched drawing points and discards an unfinished gesture on navigation', async () => {
  const current = page();
  loadDocument(vi.fn().mockResolvedValue(current));
  const { container } = render(<PdfViewer {...props} />);
  await waitFor(() => expect(current.render).toHaveBeenCalled());
  fireEvent.click(screen.getByTitle('Draw'));
  const canvas = container.querySelectorAll('canvas')[1];
  act(() => {
    fireEvent.mouseDown(canvas, { clientX: 60, clientY: 80 });
    fireEvent.mouseMove(canvas, { clientX: 120, clientY: 160 });
    fireEvent.mouseMove(canvas, { clientX: 180, clientY: 240 });
    fireEvent.mouseUp(canvas);
  });
  const ctx = contexts.get(canvas)!;
  ctx.lineTo.mockClear();
  fireEvent.change(screen.getByLabelText('Zoom'), { target: { value: '200' } });
  await waitFor(() => expect(ctx.lineTo).toHaveBeenCalledWith(120, 160));
  expect(ctx.lineTo).toHaveBeenCalledWith(180, 240);
  fireEvent.mouseDown(canvas, { clientX: 240, clientY: 320 });
  fireEvent.mouseMove(canvas, { clientX: 300, clientY: 400 });
  fireEvent.change(screen.getByLabelText('Page number'), { target: { value: '2' } });
  await waitFor(() => expect(current.render).toHaveBeenCalledTimes(3));
  fireEvent.mouseUp(canvas);
  ctx.moveTo.mockClear();
  fireEvent.change(screen.getByLabelText('Zoom'), { target: { value: '300' } });
  await waitFor(() => expect(current.render).toHaveBeenCalledTimes(4));
  expect(ctx.moveTo).not.toHaveBeenCalled();
});

it('erases a completed drawing without mutating its stored points', async () => {
  const current = page();
  loadDocument(vi.fn().mockResolvedValue(current));
  const { container } = render(<PdfViewer {...props} />);
  await waitFor(() => expect(current.render).toHaveBeenCalled());
  const canvas = container.querySelectorAll('canvas')[1];
  fireEvent.click(screen.getByTitle('Draw'));
  act(() => {
    fireEvent.mouseDown(canvas, { clientX: 60, clientY: 80 });
    fireEvent.mouseMove(canvas, { clientX: 120, clientY: 160 });
    fireEvent.mouseUp(canvas);
  });
  fireEvent.click(screen.getByTitle('Eraser'));
  act(() => {
    fireEvent.mouseDown(canvas, { clientX: 60, clientY: 80 });
    fireEvent.mouseMove(canvas, { clientX: 120, clientY: 160 });
    fireEvent.mouseUp(canvas);
  });
  const ctx = contexts.get(canvas)!;
  ctx.moveTo.mockClear();
  fireEvent.change(screen.getByLabelText('Zoom'), { target: { value: '200' } });
  await waitFor(() => expect(current.render).toHaveBeenCalledTimes(2));
  expect(ctx.moveTo).not.toHaveBeenCalled();
});

it('ignores drawing gestures on zero-sized geometry', async () => {
  const current = page();
  loadDocument(vi.fn().mockResolvedValue(current));
  const { container } = render(<PdfViewer {...props} />);
  await waitFor(() => expect(current.render).toHaveBeenCalled());
  const canvas = container.querySelectorAll('canvas')[1];
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ width: 0, height: 0 } as DOMRect);
  fireEvent.click(screen.getByTitle('Draw'));
  act(() => {
    fireEvent.mouseDown(canvas, { clientX: 60, clientY: 80 });
    fireEvent.mouseMove(canvas, { clientX: 120, clientY: 160 });
    fireEvent.mouseUp(canvas);
  });
  expect(contexts.get(canvas)!.stroke).not.toHaveBeenCalled();
});

it('clears the initiating selection before saving and never clears a new file selection afterward', async () => {
  const pending = deferred<void>();
  loadDocument();
  const selection = {
    anchorNode: null as Node | null,
    toString: () => 'selected passage', rangeCount: 1, removeAllRanges: vi.fn(),
    getRangeAt: () => ({ getClientRects: () => [{ left: 10, top: 10, width: 20, height: 20 }] }),
  };
  saveEdit.mockImplementationOnce(() => {
    expect(selection.removeAllRanges).toHaveBeenCalledTimes(1);
    return pending.promise;
  });
  vi.spyOn(window, 'getSelection').mockReturnValue(selection as any);
  const { rerender } = render(<PdfViewer {...props} />);
  selection.anchorNode = await screen.findByText('Sample text');
  fireEvent(document, new Event('selectionchange'));
  fireEvent.click(screen.getByText('Highlight'));
  expect(selection.removeAllRanges).toHaveBeenCalledTimes(1);
  expect(saveEdit).toHaveBeenCalledWith({
    documentId: file.id, pageNumber: 1, remove: [],
    add: {
      text: 'selected passage', color: expect.any(String),
      geometry: expect.objectContaining({ type: 'highlight', rects: [expect.objectContaining({
        width: 20 / 600, height: 20 / 800,
      })] }),
    },
  });
  rerender(<PdfViewer {...props} file={{ ...file, id: 'text', type: 'TXT', content: btoa('Notes') }} />);
  selection.removeAllRanges.mockClear();
  await act(async () => { pending.resolve(); });
  expect(selection.removeAllRanges).not.toHaveBeenCalled();
});

it('renders image sources with percent-positioned citation regions and extracted OCR text', async () => {
  vi.mocked(getDocumentPreview).mockResolvedValueOnce('Willow dry mass 3.60 g');
  const image = { ...file, id: 'scan', name: 'scan.png', type: 'PNG' as const, content: 'iVBORw0KGgo=' };
  const { container, rerender } = render(<PdfViewer {...scoped} file={image} focusPage={1}
    focusRegion={{ bbox: [20, 10, 60, 50], pageSize: [200, 100] }} />);
  expect(screen.getByRole('img', { name: 'scan.png' }))
    .toHaveAttribute('src', `data:image/png;base64,${image.content}`);
  const region = container.querySelector('[data-citation-region]') as HTMLElement;
  expect(region.style.left).toBe('10%');
  expect(region.style.top).toBe('10%');
  expect(region.style.width).toBe('20%');
  expect(region.style.height).toBe('40%');
  expect(screen.queryByLabelText('Page number')).toBeNull();
  expect(screen.queryByTitle('Draw')).toBeNull();
  expect(screen.queryByTitle('Highlight')).toBeNull();
  expect(getDocument).not.toHaveBeenCalled();
  expect(await screen.findByText('Willow dry mass 3.60 g')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Download scan.png' }))
    .toHaveAttribute('href', `data:image/png;base64,${image.content}`);
  expect(getDocumentPreview).toHaveBeenCalledWith('scan', 'v1', expect.any(AbortSignal));
  rerender(<PdfViewer {...scoped} file={image} focusPage={2}
    focusRegion={{ bbox: [20, 10, 60, 50], pageSize: [200, 100] }} />);
  expect(container.querySelector('[data-citation-region]')).toBeNull();
  rerender(<PdfViewer {...scoped} file={image} focusRegion={{ bbox: [60, 50, 20, 10], pageSize: [200, 100] }} />);
  const clamped = container.querySelector('[data-citation-region]') as HTMLElement;
  expect(clamped.style.left).toBe('10%');
  expect(clamped.style.top).toBe('10%');
  expect(clamped.style.width).toBe('20%');
  expect(clamped.style.height).toBe('40%');
});

it('uses JPEG mime types and cancels stale image OCR previews', async () => {
  const first = deferred<string>();
  vi.mocked(getDocumentPreview).mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error('private details'));
  const image = { ...file, id: 'photo', name: 'photo.jpg', type: 'JPG' as const, content: '/9j/4A==' };
  const { rerender, unmount } = render(<PdfViewer {...scoped} file={image} />);
  expect(screen.getByRole('img', { name: 'photo.jpg' }))
    .toHaveAttribute('src', `data:image/jpeg;base64,${image.content}`);
  expect(screen.getByRole('status')).toHaveTextContent('Loading OCR text');
  const signal = vi.mocked(getDocumentPreview).mock.calls[0][2];
  rerender(<PdfViewer {...scoped} file={image} sourceVersion="v2" />);
  expect(signal?.aborted).toBe(true);
  expect(await screen.findByRole('alert')).toHaveTextContent(/OCR text/i);
  await act(async () => first.resolve('Old private OCR text'));
  expect(screen.queryByText(/private OCR text/)).toBeNull();
  unmount();
});

it.each(['DOCX', 'PPTX', 'RTF'] as const)('offers an original download and extracted text for %s', async type => {
  const name = 'notes.' + type.toLowerCase();
  vi.mocked(getDocumentPreview).mockResolvedValueOnce('<b>λ = 500 nm</b>');
  render(<PdfViewer {...props} file={{ ...file, type, name, content: btoa('binary test') }} />);
  expect(screen.queryByText('binary test')).toBeNull();
  expect(screen.getByRole('link', { name: 'Download ' + name })).toHaveAttribute('download', name);
  expect(screen.getByRole('status')).toHaveTextContent(/loading/i);
  expect(await screen.findByText('<b>λ = 500 nm</b>')).toBeVisible();
  expect(screen.getByText(/extracted text/i)).toHaveTextContent(/images/i);
  expect(screen.getByRole('link')).toHaveAttribute('href', `data:application/octet-stream;base64,${btoa('binary test')}`);
});

it('cancels stale previews and keeps the original download after a preview failure', async () => {
  const first = deferred<string>();
  vi.mocked(getDocumentPreview).mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error('private details'));
  const doc = { ...file, type: 'DOCX' as const, name: 'notes.docx' };
  const { rerender } = render(<PdfViewer {...scoped} file={doc} />);
  const [id, version, signal] = vi.mocked(getDocumentPreview).mock.calls[0];
  expect([id, version]).toEqual([doc.id, 'v1']);
  rerender(<PdfViewer {...scoped} file={doc} sourceVersion="v2" />);
  expect(signal?.aborted).toBe(true);
  expect(await screen.findByRole('alert')).toHaveTextContent(/preview/i);
  await act(async () => first.resolve('Previous private text'));
  expect(screen.queryByText(/private/)).toBeNull();
  expect(screen.getByRole('link')).toHaveAttribute('download', doc.name);
});

it.each(['TXT', 'MD', 'RTF'] as const)('reads %s text locally and cancels when closed', async type => {
  const local = { localService: true, lang: 'en-US' };
  const synth = { getVoices: () => [local], speak: vi.fn(), cancel: vi.fn() };
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  if (type === 'RTF') vi.mocked(getDocumentPreview).mockResolvedValueOnce('Extracted notes');
  const { unmount } = render(<PdfViewer {...props} file={{ ...file, type, content: btoa('Local notes') }} />);
  fireEvent.click(await screen.findByRole('button', { name: /Read .* aloud/ }));
  await waitFor(() => expect(synth.speak).toHaveBeenCalledWith(expect.objectContaining({
    voice: local, text: type === 'RTF' ? 'Extracted notes' : 'Local notes',
  })));
  expect(getDocumentPreview).toHaveBeenCalledTimes(type === 'RTF' ? 1 : 0);
  unmount();
  expect(synth.cancel).toHaveBeenCalledOnce();
});

it('restores page annotations after closing and clears only the selected page', async () => {
  loadDocument();
  const { unmount } = render(<PdfViewer {...props} />);
  await screen.findByText('Sample text');
  fireEvent.click(screen.getByTitle('Draw'));
  const canvas = screen.getByLabelText('Page annotations');
  fireEvent.mouseDown(canvas, { clientX: 100, clientY: 200 });
  fireEvent.mouseMove(canvas, { clientX: 120, clientY: 240 });
  fireEvent.mouseUp(canvas);
  await waitFor(() => expect(saveEdit).toHaveBeenCalledTimes(1));
  const { id } = saveEdit.mock.calls[0][0].add.geometry;
  unmount();
  loadDocument();
  render(<PdfViewer {...props} />);
  await screen.findByText('Sample text');
  const ctx = contexts.get(screen.getByLabelText('Page annotations') as HTMLCanvasElement)!;
  await waitFor(() => expect(ctx.lineTo).toHaveBeenCalledWith(120, 240));
  vi.stubGlobal('confirm', () => true);
  await act(async () => { fireEvent.click(screen.getByTitle('Clear')); });
  expect(saveEdit).toHaveBeenLastCalledWith(expect.objectContaining({
    documentId: file.id, pageNumber: 1, remove: [id],
  }));
});

it('reports annotation save failures', async () => {
  saveEdit.mockRejectedValueOnce(new Error('Test failure'));
  loadDocument();
  render(<PdfViewer {...props} />);
  await screen.findByText('Sample text');
  fireEvent.click(screen.getByTitle('Text'));
  vi.stubGlobal('prompt', () => 'An annotation');
  fireEvent.mouseDown(screen.getByLabelText('Page annotations'), { clientX: 50, clientY: 70 });
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
});


it('opens a thumbnail strip, navigates pages and marks the current page', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const getPage = vi.fn().mockResolvedValue(page());
  loadDocument(getPage);
  render(<PdfViewer {...props} />);
  await screen.findByText('Sample text');
  const toggle = screen.getByRole('button', { name: 'Page thumbnails' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('region', { name: 'Page thumbnails' })).toBeNull();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const strip = screen.getByRole('region', { name: 'Page thumbnails' });
  expect(within(strip).getAllByRole('button')).toHaveLength(3);
  expect(within(strip).getByRole('button', { name: 'Go to page 1' })).toHaveAttribute('aria-current', 'page');
  await waitFor(() => expect(getPage).toHaveBeenCalledWith(3));
  fireEvent.click(within(strip).getByRole('button', { name: 'Go to page 3' }));
  await waitFor(() => expect(screen.getByLabelText('Page number')).toHaveValue(3));
  expect(within(strip).getByRole('button', { name: 'Go to page 3' })).toHaveAttribute('aria-current', 'page');
  expect(within(strip).getByRole('button', { name: 'Go to page 1' })).not.toHaveAttribute('aria-current');
  fireEvent.click(toggle);
  expect(screen.queryByRole('region', { name: 'Page thumbnails' })).toBeNull();
});

it('loads thumbnails lazily when visible and cancels pending renders on close', async () => {
  const observers: Array<{ callback: IntersectionObserverCallback; disconnect: ReturnType<typeof vi.fn> }> = [];
  class MockObserver {
    disconnect = vi.fn();
    constructor(callback: IntersectionObserverCallback) {
      observers.push({ callback, disconnect: this.disconnect });
    }
    observe() {}
    unobserve() {}
  }
  vi.stubGlobal('IntersectionObserver', MockObserver);
  const main = page();
  const pending = [2, 3].map(() => {
    const cancel = vi.fn();
    const promise = new Promise<void>(() => {});
    return { cancel, page: { ...page(), render: vi.fn(() => ({ promise, cancel })) } };
  });
  const getPage = vi.fn(async (number: number) => number === 1 ? main : pending[number - 2].page);
  loadDocument(getPage);
  render(<PdfViewer {...props} />);
  await waitFor(() => expect(main.render).toHaveBeenCalled());
  const toggle = screen.getByRole('button', { name: 'Page thumbnails' });
  fireEvent.click(toggle);
  await waitFor(() => expect(observers).toHaveLength(3));
  expect(getPage).toHaveBeenCalledTimes(1);
  act(() => {
    observers[1].callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    observers[2].callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
  });
  await waitFor(() => expect(pending[0].page.render).toHaveBeenCalled());
  expect(pending[1].page.render).toHaveBeenCalled();
  fireEvent.click(toggle);
  await waitFor(() => expect(pending[0].cancel).toHaveBeenCalledTimes(1));
  expect(pending[1].cancel).toHaveBeenCalledTimes(1);
  expect(observers.every(observer => observer.disconnect.mock.calls.length > 0)).toBe(true);
});
