import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Dashboard from '../Dashboard';
import type { Item } from '../../services/library';
import { generateQuiz, generateSummary, generateKeyTakeaways } from '../../services/studyToolsService';
import { listDocumentsFromBackend, deleteDocumentFromBackend, getDocumentContent } from '../../services/uploadService';

const purge = vi.hoisted(() => vi.fn());
vi.mock('../../lib/clerkToken', () => ({ getClerkToken: async () => 'synthetic' }));
vi.mock('../../hooks/useHighlights', () => ({ usePurgeDocumentHighlights: () => purge }));
vi.mock('../../hooks/useChatModels', async () => ({
  ChatModelsContext: (await import('react')).createContext([]),
  useChatModels: () => ({ models: [{ id: 'openrouter/free' }], loading: false, error: null, retry: vi.fn() }),
}));

vi.mock('@clerk/react', () => ({
  useUser: () => ({ user: { id: 'learner', firstName: 'Sam', emailAddresses: [] } }),
  SignOutButton: () => null,
}));

vi.mock('../../services/uploadService', () => ({
  listDocumentsFromBackend: vi.fn(), getDocumentContent: vi.fn(), deleteDocumentFromBackend: vi.fn(),
}));
vi.mock('../../services/studyToolsService', () => ({
  generateSummary: vi.fn(), generateKeyTakeaways: vi.fn(), generateQuiz: vi.fn(),
}));
vi.mock('../ChatHeader', () => ({ default: (props: any) => (
  <div data-testid="study-header"><button onClick={props.onHome}>Return to home</button>
    <button onClick={props.onProgressClick}>Progress</button>
    {props.onSplit && <button onClick={props.onSplit}>Enter split view</button>}</div>
) }));
vi.mock('../CalmChatWindow', () => ({ default: (props: any) => (<>
  <div data-testid="chat-pane"><input aria-label="Draft" />{props.files.map((f: any) => f.name).join(', ')}
    <button aria-label="Old citation" onClick={() => props.onSourceClick({
      title: 'Field.pdf', document_id: 'pdf', source_version: 'previous', page_index: 1,
    })} />
    <button aria-label="Image citation" onClick={() => props.onSourceClick({
      title: 'scan.png', document_id: 'img', source_version: 'current', page_index: 0,
      page_size: [200, 100], bbox: [10, 20, 50, 60], quote: 'Willow dry mass',
    })} />
  </div>
  <output data-testid="pending-question">{props.pendingQuestion}</output>
</>) }));
vi.mock('../PdfViewer', () => ({ default: (props: any) => (
  <div data-testid="reader-pane" data-quote={props.focusQuote} data-page={props.focusPage}
    data-region={props.focusRegion ? JSON.stringify(props.focusRegion) : ''}>
    <button onClick={props.onClose}>Close reader</button>
    <button onClick={props.onToggleSplitView}>Use split view</button>
  </div>
) }));
vi.mock('../FileUpload', () => ({ default: (props: any) => (
  <button onClick={() => props.onFilesAdded([{ id: 'upload-id', name: 'uploaded.txt', content: 'Local content', type: 'TXT', size: 13 }])}>Upload document</button>
) }));
vi.mock('../SidebarMenu', () => ({ default: (props: any) => (
  <div data-testid="sidebar">
    <button onClick={() => props.onFilesAdded([{ id: 'upload-id', name: 'uploaded.txt', content: 'Local content', type: 'TXT', size: 13 }])}>Upload document</button>
    {props.files.map((file: any) => <div key={file.id}>
      <span>{file.name}</span>
      <input type="checkbox" aria-label={`Select ${file.name}`} checked={props.selectedFileIds.has(file.id)} onChange={() => props.onToggleFile(file.id)} />
      <button onClick={() => props.onGenerateSummary(file)}>Summarize {file.id}</button>
      <button onClick={() => props.onGenerateQuiz(file)}>Quiz {file.id}</button>
      <button onClick={() => props.onGenerateTakeaways(file)}>Takeaways {file.id}</button>
       <button onClick={() => props.onFileDelete(file.id)}>Delete {file.id}</button>
       <button onClick={() => props.onFileView(file)}>Open {file.id}</button>
    </div>)}
  </div>
) }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"items":[]}')));
  vi.mocked(listDocumentsFromBackend).mockReset().mockResolvedValue({ documents: [
    { id: 'server-id', filename: 'biology.txt', chunks: 1, size: 23 },
  ] });
  vi.mocked(generateSummary).mockResolvedValue({ id: 'summary', documentId: 'server-id', mode: 'detailed', content: 'Biology summary', generatedAt: new Date() });
  vi.mocked(generateKeyTakeaways).mockResolvedValue(['Plants use sunlight.']);
  vi.mocked(getDocumentContent).mockResolvedValue('Restored content');
});
afterEach(() => { vi.unstubAllGlobals(); });

it('resumes versioned quick practice after reload without generating again and clears it on finish', async () => {
  const values = new Map<string, string>();
  vi.mocked(localStorage.getItem).mockImplementation(key => values.get(key) ?? null);
  vi.mocked(localStorage.setItem).mockImplementation((key, value) => { values.set(key, value); });
  vi.mocked(localStorage.removeItem).mockImplementation(key => { values.delete(key); });
  const source = { id: 'a', filename: 'Trees.txt', chunks: 1, size: 23, source_version: 'v2' };
  vi.mocked(listDocumentsFromBackend).mockResolvedValue({ documents: [source] });
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  try {
    const first = render(<Dashboard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Trees.txt' }));
    await screen.findByTestId('reader-pane');
    click('Quiz a');
    click('Write my own');
    fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: 'Which tree?' } });
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'Alder' } });
    click('Start practice');
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'Ald' } });
    first.unmount();
    const second = render(<Dashboard />);
    fireEvent.click(await screen.findByRole('button', { name: /Resume practice.*Trees.txt/ }));
    expect(screen.getByLabelText('Your answer')).toHaveValue('Ald');
    click('I don’t know');
    click('Close quiz');
    click('Open Trees.txt');
    await screen.findByTestId('reader-pane');
    click('Quiz a');
    expect(screen.getByText('Marked for review')).toBeVisible();
    click('Finish Quiz');
    await screen.findByText('Saved to progress');
    click('Close');
    expect(screen.getByText('Schedule review')).toBeVisible();
    expect(generateQuiz).not.toHaveBeenCalled();
    second.unmount();
    render(<Dashboard />);
    await screen.findByRole('button', { name: 'Open Trees.txt' });
    expect(screen.queryByText(/Resume practice/)).toBeNull();
    expect([...values.values()].some(value => value.includes('Which tree?'))).toBe(false);
  } finally {
    vi.mocked(localStorage.getItem).mockReset();
    vi.mocked(localStorage.setItem).mockReset();
    vi.mocked(localStorage.removeItem).mockReset();
  }
});

it('resumes quick practice for legacy documents without a source version', async () => {
  const values = new Map<string, string>();
  vi.mocked(localStorage.getItem).mockImplementation(key => values.get(key) ?? null);
  vi.mocked(localStorage.setItem).mockImplementation((key, value) => { values.set(key, value); });
  vi.mocked(localStorage.removeItem).mockImplementation(key => { values.delete(key); });
  vi.mocked(listDocumentsFromBackend).mockResolvedValue({ documents: [
    { id: 'a', filename: 'Legacy.txt', chunks: 1, size: 23 },
  ] });
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  try {
    const first = render(<Dashboard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Legacy.txt' }));
    await screen.findByTestId('reader-pane');
    click('Quiz a');
    click('Write my own');
    fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: 'Which tree?' } });
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'Alder' } });
    click('Start practice');
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'Ald' } });
    first.unmount();
    render(<Dashboard />);
    fireEvent.click(await screen.findByRole('button', { name: /Resume practice.*Legacy.txt/ }));
    expect(screen.getByLabelText('Your answer')).toHaveValue('Ald');
  } finally {
    vi.mocked(localStorage.getItem).mockReset();
    vi.mocked(localStorage.setItem).mockReset();
    vi.mocked(localStorage.removeItem).mockReset();
  }
});

it('recovers from a provider failure into source-linked practice, progress and a scheduled Studio task', async () => {
  vi.mocked(listDocumentsFromBackend).mockResolvedValueOnce({ documents: [
    { id: 'a', filename: 'Trees.txt', chunks: 1, size: 23, source_version: 'v2' },
    { id: 'b', filename: 'Other.txt', chunks: 1, size: 12 },
  ] });
  vi.mocked(generateQuiz).mockRejectedValueOnce(new Error('Free model unavailable.'));
  const items: Item[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    if (options.method !== 'POST') return Response.json({ items });
    expect(url).toMatch(/\/api\/library$/);
    expect(options.headers).toMatchObject({ Authorization: 'Bearer synthetic' });
    const saved = { ...JSON.parse(String(options.body)), id: String(items.length), revision: 1,
      updated_at: new Date().toISOString(), shared: false };
    items.push(saved);
    return Response.json(saved);
  }));
  render(<Dashboard />);
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open Trees.txt' }));
  await screen.findByTestId('reader-pane');
  click('Quiz a');
  click('Generate Quiz');
  expect(await screen.findByText('Free model unavailable.')).toBeVisible();
  expect(generateQuiz).toHaveBeenCalledWith('a', 5, 'mixed');
  click('Write my own');
  fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: 'Which tree?' } });
  fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'Alder' } });
  click('Start practice');
  expect(generateQuiz).toHaveBeenCalledTimes(1);
  expect(items).toHaveLength(0);
  click('I don’t know');
  click('Finish Quiz');
  await screen.findByText('Saved to progress');
  const sources = [{ document_id: 'a', title: 'Trees.txt', source_version: 'v2' }];
  expect(items[0]).toMatchObject({ kind: 'attempt', sources, data: { score: 0, total: 1,
    missed: [{ question: 'Which tree?', correctAnswer: 'Alder', sourceIndexes: [0] }] } });
  click('Close');
  click('Schedule review');
  expect(screen.getByLabelText('Text')).toHaveValue('Which tree?');
  const due = screen.getByLabelText('Due date');
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  expect(due).toHaveValue(tomorrow.toLocaleDateString('sv-SE'));
  fireEvent.change(due, { target: { value: '2030-06-02' } });
  expect(items).toHaveLength(1);
  click('Save');
  await waitFor(() => expect(items[1]).toMatchObject({ kind: 'task', body: 'Which tree?', sources, data: { due: '2030-06-02' } }));
  click('Close Studio');
  click('Progress');
  expect(await screen.findByText('Needs review: Which tree?')).toBeVisible();
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Study Studio' })).getByRole('button', { name: 'Planner' }));
  expect(await screen.findByRole('checkbox', { name: 'Complete Review missed questions: Trees.txt' })).toBeVisible();
});

it('offers no review task after a successful retry resolves the missed question', async () => {
  render(<Dashboard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open biology.txt' }));
  await screen.findByTestId('reader-pane');
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  click('Quiz server-id');
  click('Write my own');
  fireEvent.change(screen.getByLabelText('Question 1'), { target: { value: 'Which tree?' } });
  fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'Alder' } });
  click('Start practice');
  expect(generateQuiz).not.toHaveBeenCalled();
  click('I don’t know');
  click('Finish Quiz');
  await screen.findByText('Saved to progress');
  click('Retry missed (1)');
  fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'Alder' } });
  click('Submit Answer');
  click('Finish Quiz');
  await screen.findByText('Saved to progress');
  click('Close');
  expect(screen.queryByText('Schedule review')).toBeNull();
});

it('ignores a late provider response after closing and starting manual practice', async () => {
  let finish!: (quiz: Awaited<ReturnType<typeof generateQuiz>>) => void;
  vi.mocked(generateQuiz).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  render(<Dashboard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open biology.txt' }));
  await screen.findByTestId('reader-pane');
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  click('Quiz server-id');
  click('Generate Quiz');
  click('Close quiz generator');
  click('Quiz server-id');
  click('Write my own');
  await act(async () => finish({ id: 'old', userId: 'learner', documentId: 'server-id', totalQuestions: 1,
    questions: [{ id: 'old', type: 'true-false', difficulty: 'easy', question: 'Old?', correctAnswer: 'True', explanation: '' }] }));
  expect(screen.getByLabelText('Question 1')).toBeVisible();
  expect(screen.queryByText('Old?')).toBeNull();
});

it('retries an unavailable agenda and resets the material search from Home', async () => {
  vi.mocked(fetch).mockRejectedValueOnce(new Error('Offline'));
  render(<Dashboard />);
  fireEvent.click(await screen.findByRole('button', { name: /load your agenda. Retry/ }));
  expect(await screen.findByRole('button', { name: 'Schedule a task' })).toBeVisible();
  const search = screen.getByRole('searchbox', { name: 'Search materials' });
  fireEvent.change(search, { target: { value: 'missing' } });
  fireEvent.click(screen.getByRole('button', { name: 'Home' }));
  expect(search).toHaveValue('');
  expect(screen.getByRole('main')).toHaveFocus();
});

it('opens the due queue and planner from Home and refreshes the agenda after Studio closes', async () => {
  const card = { front: 'Tree?', back: 'Alder', sourceIndexes: [0] };
  const future = { ...card, nextReviewDate: '2099-01-01T12:00:00Z' };
  const deck = { id: 'a', revision: 1, title: 'Trees', kind: 'cards', body: '', sources: [],
    data: { cards: [card, future] } };
  const task = { ...deck, id: 'b', title: 'Read chapter', kind: 'task', data: { due: '2001-01-01' } };
  const done = { ...task, id: 'c', title: 'Finished', data: { due: '2000-01-01', done: true } };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: [done, deck, task] }))));
  try {
    render(<Dashboard />);
    const nav = within(screen.getByRole('navigation', { name: 'Study navigation' }));
    for (const name of ['Home', 'Library', 'Review', 'Planner', 'Progress']) {
      expect(nav.getByRole('button', { name })).toBeVisible();
    }
    fireEvent.click(await screen.findByRole('button', { name: 'Review 1 card due' }));
    const studio = within(screen.getByRole('dialog', { name: 'Study Studio' }));
    expect(studio.getByRole('button', { name: 'Review' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(await studio.findByRole('button', { name: 'Trees' }));
    expect(studio.getByText('Tree?')).toBeVisible();
    deck.data.cards = [future];
    fireEvent.click(studio.getByRole('button', { name: 'Close Studio' }));
    await screen.findByText('No cards due');
    fireEvent.click(screen.getByRole('button', { name: /Overdue.*Read chapter/ }));
    expect(await screen.findByRole('checkbox', { name: 'Complete Read chapter' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Study calendar' })).toBeVisible();
  } finally { vi.unstubAllGlobals(); }
});

it('shows a full-height Home without the study header and keeps study sources mounted off-canvas', async () => {
  render(<Dashboard />);
  expect(screen.getByRole('heading', { name: 'What are you learning today?' })).toBeInTheDocument();
  expect(screen.queryByTestId('study-header')).not.toBeInTheDocument();
  expect(screen.getByTestId('sidebar').parentElement).toHaveAttribute('hidden');
  expect(screen.getByTestId('sidebar').parentElement).toHaveAttribute('inert');
  fireEvent.click(await screen.findByRole('button', { name: 'Open biology.txt' }));
  expect(await screen.findByTestId('reader-pane')).toBeInTheDocument();
  expect(screen.getByTestId('study-header')).toBeInTheDocument();
  expect(screen.getByTestId('sidebar').parentElement).not.toHaveAttribute('hidden');
  expect(getDocumentContent).toHaveBeenCalledWith('server-id');
  expect(screen.getByRole('checkbox', { name: 'Select biology.txt' })).toBeChecked();
});

it('returns Home from the study header without clearing the selection', async () => {
  render(<Dashboard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open biology.txt' }));
  await screen.findByTestId('reader-pane');
  fireEvent.click(screen.getByRole('button', { name: 'Return to home' }));
  expect(screen.getByRole('heading', { name: 'Welcome back, Sam.' })).toBeInTheDocument();
  expect(screen.queryByTestId('study-header')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Continue reading biology.txt/i }));
  expect(await screen.findByTestId('reader-pane')).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'Select biology.txt' })).toBeChecked();
  expect(getDocumentContent).toHaveBeenCalledTimes(1);
});

it('restores indexed documents and generates a summary on the first click', async () => {
  render(<Dashboard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open biology.txt' }));
  fireEvent.click(await screen.findByText('Summarize server-id'));
  await waitFor(() => expect(generateSummary).toHaveBeenCalledWith('server-id', 'detailed'));
  expect(await screen.findByText('Biology summary')).toBeInTheDocument();
});

it('generates takeaways on the first click', async () => {
  render(<Dashboard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open biology.txt' }));
  fireEvent.click(await screen.findByText('Takeaways server-id'));
  await waitFor(() => expect(generateKeyTakeaways).toHaveBeenCalledWith('server-id', 5));
  expect(await screen.findByText('Plants use sunlight.')).toBeInTheDocument();
});

it('keeps a document visible when backend deletion fails', async () => {
  vi.mocked(deleteDocumentFromBackend).mockResolvedValue(false);
  render(<Dashboard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open biology.txt' }));
  fireEvent.click(await screen.findByText('Delete server-id'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not delete');
  expect(within(screen.getByTestId('sidebar')).getByText('biology.txt')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});

const openPdf = async () => {
  vi.mocked(listDocumentsFromBackend).mockResolvedValue({ documents: [
    { id: 'pdf', filename: 'Field.pdf', chunks: 2, size: 50, source_version: 'current' },
  ] });
  const view = render(<Dashboard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open Field.pdf' }));
  await screen.findByTestId('reader-pane');
  return view;
};

it('leaves all annotations alone when the document API refuses a PDF deletion', async () => {
  vi.mocked(deleteDocumentFromBackend).mockResolvedValue(false);
  await openPdf();
  fireEvent.click(screen.getByText('Delete pdf'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not delete');
  expect(purge).not.toHaveBeenCalled();
  expect(screen.getByTestId('reader-pane')).toBeVisible();
});

it('retries orphaned annotation cleanup after reload without repeating the document deletion', async () => {
  const storage = new Map<string, string>();
  vi.mocked(localStorage.getItem).mockImplementation(key => storage.get(key) ?? null);
  vi.mocked(localStorage.setItem).mockImplementation((key, value) => { storage.set(key, value); });
  vi.mocked(localStorage.removeItem).mockImplementation(key => { storage.delete(key); });
  vi.mocked(deleteDocumentFromBackend).mockResolvedValue(true);
  purge.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const view = await openPdf();
  fireEvent.click(screen.getByText('Delete pdf'));
  await screen.findByRole('button', { name: 'Retry annotation cleanup' });
  expect(screen.queryByTestId('reader-pane')).toBeNull();
  view.unmount();
  vi.mocked(listDocumentsFromBackend).mockResolvedValue({ documents: [] });
  render(<Dashboard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry annotation cleanup' }));
  await waitFor(() => expect(screen.queryByText('Retry annotation cleanup')).toBeNull());
  expect(purge).toHaveBeenCalledTimes(2);
  expect(purge).toHaveBeenLastCalledWith('pdf');
  expect(deleteDocumentFromBackend).toHaveBeenCalledTimes(1);
  expect([...storage.values()].some(value => value.includes('"pdf"'))).toBe(false);
  vi.mocked(localStorage.getItem).mockReset();
  vi.mocked(localStorage.setItem).mockReset();
  vi.mocked(localStorage.removeItem).mockReset();
});

it('restores the last successfully opened material ahead of newer uploads on reload', async () => {
  const storage = new Map<string, string>();
  vi.mocked(localStorage.getItem).mockImplementation(key => storage.get(key) ?? null);
  vi.mocked(localStorage.setItem).mockImplementation((key, value) => { storage.set(key, value); });
  vi.mocked(listDocumentsFromBackend).mockResolvedValue({ documents: [
    { id: 'newer', filename: 'Latest.txt', chunks: 1, size: 50, created_at: '2026-12-01' },
    { id: 'older', filename: 'Reading.txt', chunks: 2, size: 50, created_at: '2026-10-01' },
  ] });
  const view = render(<Dashboard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open Reading.txt' }));
  await screen.findByTestId('reader-pane');
  view.unmount();
  render(<Dashboard />);
  const resume = await screen.findByRole('button', { name: /Continue reading Reading.txt/ });
  expect(screen.getAllByRole('button', { name: /Open recent material/ })[0]).toHaveTextContent('Reading.txt');
  fireEvent.click(resume);
  expect(await screen.findByTestId('chat-pane')).toHaveTextContent(/^Reading.txt$/);
  vi.mocked(localStorage.getItem).mockReset();
  vi.mocked(localStorage.setItem).mockReset();
});

it('opens a missed Studio question in the tutor with only its cited current source', async () => {
  vi.mocked(listDocumentsFromBackend).mockResolvedValue({ documents: [
    { id: 'a', filename: 'A.txt', chunks: 1, size: 1, source_version: 'v1' },
    { id: 'b', filename: 'B.txt', chunks: 1, size: 1, source_version: 'v2' },
  ] });
  const attempt = {
    id: 'attempt', kind: 'attempt', title: 'Field quiz', body: '0/1 correct', revision: 1, shared: false,
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    sources: [{ document_id: 'a', source_version: 'v1', title: 'A.txt' },
      { document_id: 'b', source_version: 'v2', title: 'B.txt' }],
    data: { score: 0, total: 1, seconds: 12, missed: [{ question: 'Why B?', type: 'true-false',
      difficulty: 'easy', correctAnswer: 'True', explanation: 'Because B.', sourceIndexes: [1] }] },
  };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: [attempt] }))));
  try {
    render(<Dashboard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open A.txt' }));
    await screen.findByTestId('reader-pane');
    fireEvent.click(screen.getByRole('button', { name: 'Progress' }));
    const studio = await screen.findByRole('dialog', { name: 'Study Studio' });
    fireEvent.click(await within(studio).findByRole('button', { name: 'Explain with tutor: Why B?' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Study Studio' })).toBeNull());
    expect(screen.getByTestId('chat-pane')).toHaveTextContent(/^B.txt$/);
    const pending = screen.getByTestId('pending-question');
    expect(pending).toHaveTextContent('Question: Why B?');
    expect(pending).toHaveTextContent('Saved answer: True');
    expect(pending).toHaveTextContent('using only my selected sources');
    expect(screen.getByLabelText('Select A.txt')).not.toBeChecked();
    expect(screen.getByLabelText('Select B.txt')).toBeChecked();
  } finally { vi.unstubAllGlobals(); }
});

it('opens a Studio citation from Home with only the cited source in scope', async () => {
  vi.mocked(listDocumentsFromBackend).mockResolvedValue({ documents: [
    { id: 'a', filename: 'A.txt', chunks: 1, size: 1 },
    { id: 'b', filename: 'B.txt', chunks: 1, size: 1 },
  ] });
  const saved = { id: 'note', kind: 'note', title: 'Reading', body: 'Read A', revision: 1,
    sources: [{ document_id: 'a', title: 'A.txt', quote: 'Willow mass' }] };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: [saved] }))));
  try {
    render(<Dashboard />);
    await screen.findByRole('button', { name: 'Open B.txt' });
    fireEvent.click(screen.getByRole('button', { name: 'Study Studio' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reading' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Study Studio' })).getByRole('button', { name: 'Open A.txt' }));
    expect(await screen.findByTestId('chat-pane')).toHaveTextContent(/^A.txt$/);
    expect(await screen.findByTestId('reader-pane')).toHaveAttribute('data-quote', 'Willow mass');
  } finally { vi.unstubAllGlobals(); }
});

it('opens image citations on page 1 with the cited OCR region and deletes images without PDF annotation cleanup', async () => {
  vi.mocked(listDocumentsFromBackend).mockResolvedValue({ documents: [
    { id: 'img', filename: 'scan.png', chunks: 1, size: 40, source_version: 'current' },
  ] });
  vi.mocked(getDocumentContent).mockResolvedValue('iVBORw0KGgo=');
  vi.mocked(deleteDocumentFromBackend).mockResolvedValue(true);
  render(<Dashboard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open scan.png' }));
  await screen.findByTestId('reader-pane');
  fireEvent.click(screen.getByLabelText('Image citation'));
  await waitFor(() => expect(screen.getByTestId('reader-pane')).toHaveAttribute('data-page', '1'));
  const pane = screen.getByTestId('reader-pane');
  expect(pane).toHaveAttribute('data-quote', 'Willow dry mass');
  expect(pane).toHaveAttribute('data-region', JSON.stringify({ bbox: [10, 20, 50, 60], pageSize: [200, 100] }));
  fireEvent.click(screen.getByText('Delete img'));
  await waitFor(() => expect(deleteDocumentFromBackend).toHaveBeenCalledWith('img'));
  expect(purge).not.toHaveBeenCalled();
  expect(screen.queryByTestId('reader-pane')).toBeNull();
});

it('does not apply a citation from an older revision to the latest PDF', async () => {
  await openPdf();
  fireEvent.click(screen.getByText('Close reader'));
  fireEvent.click(screen.getByLabelText('Old citation'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/version/i);
  expect(screen.queryByTestId('reader-pane')).toBeNull();
});

it('retries document loading without replacing uploads or resetting selection', async () => {
  let resolveRetry!: (value: Awaited<ReturnType<typeof listDocumentsFromBackend>>) => void;
  vi.mocked(listDocumentsFromBackend)
    .mockRejectedValueOnce(new Error('Could not load your documents. Please try again.'))
    .mockImplementationOnce(() => new Promise(resolve => { resolveRetry = resolve; }));
  render(<Dashboard />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your documents');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(screen.getByRole('button', { name: 'Retrying…' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Upload document' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open uploaded.txt' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select uploaded.txt' }));

  await act(async () => resolveRetry({ documents: [
    { id: 'server-id', filename: 'biology.txt', chunks: 1, size: 23 },
    { id: 'upload-id', filename: 'uploaded.txt', chunks: 1, size: 13 },
  ] }));

  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(within(screen.getByTestId('sidebar')).getByText('biology.txt')).toBeInTheDocument();
  expect(within(screen.getByTestId('sidebar')).getAllByText('uploaded.txt')).toHaveLength(1);
  expect(screen.getByRole('checkbox', { name: 'Select uploaded.txt' })).not.toBeChecked();
  expect(listDocumentsFromBackend).toHaveBeenCalledTimes(2);
});

it('can dismiss a document list error without another request', async () => {
  vi.mocked(listDocumentsFromBackend).mockRejectedValueOnce(new Error('Could not load your documents.'));
  render(<Dashboard />);
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(listDocumentsFromBackend).toHaveBeenCalledTimes(1);
});

it('keeps one chat pane when opening split view', async () => {
  render(<Dashboard />);
  fireEvent.click(screen.getByRole('button', { name: 'Upload document' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open uploaded.txt' }));
  await screen.findByTestId('reader-pane');
  fireEvent.click(screen.getByRole('button', { name: 'Enter split view' }));
  expect(screen.getAllByTestId('chat-pane')).toHaveLength(1);
});

it('lets keyboard users resize the document pane in the standard reader layout', async () => {
  render(<Dashboard />);
  fireEvent.click(screen.getByRole('button', { name: 'Upload document' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open uploaded.txt' }));
  await screen.findByTestId('reader-pane');
  const separator = screen.getByRole('separator', { name: 'Resize document pane' });
  fireEvent.keyDown(separator, { key: 'ArrowRight' });
  expect(separator).toHaveAttribute('aria-valuenow', '63');
  fireEvent.keyDown(separator, { key: 'End' });
  fireEvent.keyDown(separator, { key: 'ArrowRight' });
  expect(separator).toHaveAttribute('aria-valuenow', '70');
});

it('opens only saved sources and lets the learner explicitly save a new selection', async () => {
  const key = 'studySpaces:learner';
  const space = { id: 'optics', name: 'Optics', ids: ['server-id'] };
  vi.mocked(localStorage.getItem).mockImplementation(k => k === key ? JSON.stringify([space]) : null);
  render(<Dashboard />);
  await screen.findByText('New space');
  fireEvent.click(screen.getByRole('button', { name: 'Upload document' }));
  fireEvent.click(screen.getByText('Optics'));
  expect(screen.getByTestId('chat-pane')).toHaveTextContent(/^biology.txt$/);
  fireEvent.click(screen.getByLabelText('Select uploaded.txt'));
  expect(screen.getByTestId('chat-pane')).toHaveTextContent('uploaded.txt');
  expect(localStorage.setItem).not.toHaveBeenCalledWith(key, expect.anything());
  fireEvent.click(screen.getByText('Save sources'));
  expect(localStorage.setItem).toHaveBeenCalledWith(key, JSON.stringify([{ ...space, ids: ['server-id', 'upload-id'] }]));
  expect(screen.queryByText('Save sources')).toBeNull();
  vi.mocked(localStorage.getItem).mockReset();
});

it('opens search and commands with the keyboard, ignores typing, and opens a chosen source', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ items: [] })));
  vi.stubGlobal('fetch', fetchMock);
  try {
    render(<Dashboard />);
    const materialSearch = await screen.findByRole('searchbox', { name: 'Search materials' });
    fireEvent.keyDown(materialSearch, { key: 'k', ctrlKey: true });
    expect(screen.queryByRole('dialog', { name: 'Search and commands' })).not.toBeInTheDocument();
    const drawer = screen.getByTestId('sidebar');
    drawer.setAttribute('aria-modal', 'true');
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    drawer.removeAttribute('aria-modal');
    expect(screen.queryByRole('dialog', { name: 'Search and commands' })).toBeNull();

    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Search and commands' });
    const input = within(dialog).getByRole('combobox');
    await waitFor(() => expect(input).toHaveFocus());
    expect(await within(dialog).findByRole('status')).toHaveTextContent(/results/i);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/library'), expect.objectContaining({ method: 'GET' }));

    fireEvent.change(input, { target: { value: 'biology' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByTestId('reader-pane')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Search and commands' })).not.toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('keeps the focus deadline across reader navigation and stops counting at zero', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"items":[]}')));
  try {
    render(<Dashboard />);
    const file = await screen.findByRole('button', { name: 'Open biology.txt' });
    fireEvent.click(screen.getByRole('button', { name: 'Search and commands' }));
    const start = await screen.findByRole('option', { name: /Start 25-minute focus timer/ });
    vi.useFakeTimers();
    fireEvent.click(start);
    expect(screen.getByRole('timer')).toHaveTextContent('25:00');
    await act(async () => { fireEvent.click(file); });
    expect(screen.getByTestId('reader-pane')).toBeVisible();
    vi.setSystemTime(Date.now() + 1499000);
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText('Focus session ended.')).toBeVisible();
    fireEvent.click(screen.getByText('Dismiss timer'));
    expect(screen.queryByText('Focus session ended.')).toBeNull();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('opens keyboard shortcut help from the home button and the question-mark key', async () => {
  render(<Dashboard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Keyboard shortcuts' }));
  expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Close keyboard shortcuts' }));
  expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument();
  fireEvent.keyDown(document.body, { key: '?', shiftKey: true });
  expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
});

it('opens the reader on narrow screens and returns to chat on close', async () => {
  const originalWidth = window.innerWidth;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
  render(<Dashboard />);
  fireEvent.click(screen.getByRole('button', { name: 'Upload document' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open uploaded.txt' }));
  expect(await screen.findByTestId('reader-pane')).toBeInTheDocument();
  expect(screen.getByTestId('chat-pane')).not.toBeVisible();
  const reader = screen.getByTestId('reader-pane');
  fireEvent.click(screen.getByRole('button', { name: 'Study' }));
  expect(reader).not.toBeVisible();
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'Explain this' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reader' }));
  expect(reader).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Close reader' }));
  expect(screen.getByLabelText('Draft')).toBeVisible();
  expect(screen.getByLabelText('Draft')).toHaveValue('Explain this');
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
});
