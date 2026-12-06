import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PdfViewer from '../PdfViewer';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/build/pdf.mjs';

vi.mock('../../hooks/useHighlights', () => ({ useHighlights: () => ({ createHighlight: vi.fn() }) }));
vi.mock('pdfjs-dist/build/pdf.mjs', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: vi.fn(() => ({ promise: Promise.resolve({ numPages: 0 }) })),
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const file = { id: 'synthetic', name: 'Synthetic.pdf', type: 'PDF' as const, size: 8, content: btoa('%PDF-1.4') };

it('configures a locally bundled worker before opening PDF bytes', async () => {
  render(<PdfViewer file={file} onClose={() => {}} onAskAboutSelection={() => {}} />);
  await waitFor(() => expect(getDocument).toHaveBeenCalled());
  expect(GlobalWorkerOptions.workerSrc).toContain('pdf.worker');
  expect(GlobalWorkerOptions.workerSrc).not.toMatch(/^https?:/);
});

it('announces a failed PDF instead of leaving a blank reader', async () => {
  vi.mocked(getDocument).mockReturnValueOnce({ promise: Promise.reject(new Error('Synthetic PDF error')) } as any);
  render(<PdfViewer file={file} onClose={() => {}} onAskAboutSelection={() => {}} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not open this PDF');
});

it('clears PDF errors when the same reader switches to text', async () => {
  vi.mocked(getDocument).mockReturnValueOnce({ promise: Promise.reject(new Error('Synthetic PDF error')) } as any);
  const { rerender } = render(<PdfViewer file={file} onClose={() => {}} onAskAboutSelection={() => {}} />);
  await screen.findByRole('alert');
  rerender(<PdfViewer file={{ ...file, id: 'text', type: 'TXT', content: btoa('Synthetic notes') }} onClose={() => {}} onAskAboutSelection={() => {}} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByText('Synthetic notes')).toBeInTheDocument();
});

it('ignores an old PDF failure after switching to text', async () => {
  let reject!: (reason: Error) => void;
  vi.mocked(getDocument).mockReturnValueOnce({ promise: new Promise((_, fail) => { reject = fail; }) } as any);
  const { rerender } = render(<PdfViewer file={file} onClose={() => {}} onAskAboutSelection={() => {}} />);
  await waitFor(() => expect(getDocument).toHaveBeenCalled());
  expect(screen.getByRole('status')).toHaveTextContent('Opening PDF');
  rerender(<PdfViewer file={{ ...file, id: 'text', type: 'TXT', content: btoa('Synthetic notes') }} onClose={() => {}} onAskAboutSelection={() => {}} />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  reject(new Error('Old synthetic request'));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
