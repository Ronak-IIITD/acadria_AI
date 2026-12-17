import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PdfViewer from '../PdfViewer';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/build/pdf.mjs';

const { saveEdit } = vi.hoisted(() => ({ saveEdit: vi.fn() }));
const pages = new Map<string, unknown[]>();
vi.mock('convex/react', async () => {
  const { useReducer } = await import('react');
  return {
    useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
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
  expect(screen.getByLabelText('Zoom')).toHaveValue('150');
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

it.each(['DOCX', 'PPTX', 'RTF'] as const)('offers an original download for %s', type => {
  const name = 'notes.' + type.toLowerCase();
  render(<PdfViewer {...props} file={{ ...file, type, name, content: btoa('binary test') }} />);
  expect(screen.queryByText('binary test')).toBeNull();
  expect(screen.getByRole('link', { name: 'Download ' + name })).toHaveAttribute('download', name);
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
