import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { conversationKey } from '../../lib/chatHistory';
import { getAiResponse, getAiSummary } from '../../services/geminiService';
import CalmChatWindow from '../CalmChatWindow';
import ChatSummaryDialog from '../ChatSummaryDialog';

vi.mock('../../services/geminiService', () => ({ getAiResponse: vi.fn(), getAiSummary: vi.fn() }));
vi.mock('../CodeCanvas', () => ({ default: () => null }));
vi.mock('../FileIcon', () => ({ default: ({ type }: { type: string }) => <span data-testid="file-icon">{type}</span> }));

const auth = vi.hoisted(() => ({
  isLoaded: true, isSignedIn: true, userId: 'user-1' as string | null,
}));
vi.mock('@clerk/react', () => ({ useAuth: () => auth }));

it('opens summary choices in a native modal, keeps its callbacks, and restores focus on dismissal', () => {
  const trigger = document.createElement('button');
  document.body.append(trigger);
  trigger.focus();
  const file = { id: 'source', name: 'Notes.txt', type: 'TXT' as const, content: '', size: 1 };
  const props = {
    files: [file], hasMessages: true, onViewChange: vi.fn(), onClose: vi.fn(), onRequestSummary: vi.fn(),
  };
  const { rerender, unmount } = render(<ChatSummaryDialog {...props} view="options" />);
  const dialog = screen.getByRole('dialog', { name: 'Generate Summary' });
  expect(dialog).toBeInstanceOf(HTMLDialogElement);
  expect(dialog).toHaveAttribute('open');
  expect(screen.getByRole('button', { name: 'Close summary options' })).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: /Chat History/ }));
  expect(props.onRequestSummary).toHaveBeenCalledWith('chat');
  fireEvent.click(screen.getByRole('button', { name: /A Document/ }));
  expect(props.onViewChange).toHaveBeenCalledWith('selectFile');
  rerender(<ChatSummaryDialog {...props} view="selectFile" />);
  expect(screen.getByRole('dialog', { name: 'Select a Document' })).toHaveAttribute('open');
  fireEvent.click(screen.getByRole('button', { name: file.name }));
  expect(props.onRequestSummary).toHaveBeenCalledWith('document', file);
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(props.onClose).toHaveBeenCalledOnce();
  unmount();
  expect(trigger).toHaveFocus();
  trigger.remove();
});

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', undefined);
  Object.assign(auth, { isLoaded: true, isSignedIn: true, userId: 'user-1' });
  vi.mocked(getAiResponse).mockReset().mockResolvedValue({ blocks: [{ type: 'text', value: 'Plants use sunlight.' }], suggestions: [], sources: [] });
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

it('sends the newly selected exact model without unsupported web search', async () => {
  const files = [{ id: 'doc-1', name: 'notes.txt', type: 'TXT' as const, content: '', size: 1 }];
  const props = { files, onModelChange: vi.fn(), levelUpEnabled: true, onToggleLevelUp: vi.fn() };
  const { rerender } = render(<CalmChatWindow {...props} model={'openrouter/free'} />);
  expect(screen.queryByRole('switch', { name: 'Web Search' })).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), { target: { value: 'Explain plants' } });

  const model = 'nvidia/nemotron-3.5-lightning:free';
  rerender(<CalmChatWindow {...props} model={model} />);
  expect(screen.queryByPlaceholderText(/web search enabled/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(getAiResponse).toHaveBeenCalledWith('Explain plants', files, false, model, true, undefined, expect.any(AbortSignal)));
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Model' })).toBeEnabled());

  rerender(<CalmChatWindow {...props} model={'openrouter/free'} />);
  expect(screen.queryByRole('switch', { name: 'Web Search' })).toBeNull();
  fireEvent.change(screen.getByPlaceholderText('Ask anything'), { target: { value: 'Explain roots' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(getAiResponse).toHaveBeenLastCalledWith('Explain roots', files, false, 'openrouter/free', true, undefined, expect.any(AbortSignal)));
});

it('gives the source-ready empty state a heading and a short labeled composer', () => {
  render(<CalmChatWindow
    files={[{ id: 'doc-ready', name: 'notes.txt', type: 'TXT', content: '', size: 1 }]}
    model={'openrouter/free'} onModelChange={vi.fn()}
    levelUpEnabled={false} onToggleLevelUp={vi.fn()}
  />);
  expect(screen.getByRole('heading', { name: 'How would you like to study?' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
  expect(screen.getByRole('heading', { name: 'What would you like to learn?' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveAttribute('placeholder', 'Ask anything');
  expect(screen.getByText('Your question')).toBeInTheDocument();
});

it('lets a starter prepare a question without making a request until Send', async () => {
  const files = [{ id: 'doc-ready', name: 'notes.txt', type: 'TXT' as const, content: '', size: 1 }];
  render(<CalmChatWindow files={files} model={'openrouter/free'}
    onModelChange={vi.fn()} levelUpEnabled={false} onToggleLevelUp={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
  fireEvent.click(screen.getByRole('button', { name: /See the big picture/ }));
  const question = screen.getByRole('textbox', { name: 'Your question' });
  expect(question).toHaveValue('Give me an overview of the most important ideas in my selected sources.');
  expect(question).toHaveFocus();
  expect(getAiResponse).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(getAiResponse).toHaveBeenCalledWith(
    'Give me an overview of the most important ideas in my selected sources.', files, false, 'openrouter/free', false, undefined, expect.any(AbortSignal),
  ));
});

it('opens the real source drawer from the no-source welcome', () => {
  const onOpenSources = vi.fn();
  render(<CalmChatWindow files={[]} model={'openrouter/free'} onModelChange={vi.fn()}
    levelUpEnabled={false} onToggleLevelUp={vi.fn()} onOpenSources={onOpenSources} />);
  fireEvent.click(screen.getByRole('button', { name: /Choose your sources/ }));
  expect(onOpenSources).toHaveBeenCalledOnce();
  expect(screen.getByRole('textbox', { name: 'Your question' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: /See the big picture/ })).not.toBeInTheDocument();
});

it.each([
  'nvidia/nemotron-3.5-lightning:free',
  'google/gemma-4-31b-it:free',
])('uses the latest selection %s even when the question and search setting are unchanged', async (id) => {
  const files = [{ id: 'doc-1', name: 'notes.txt', type: 'TXT' as const, content: '', size: 1 }];
  const props = { files, onModelChange: vi.fn(), levelUpEnabled: false, onToggleLevelUp: vi.fn() };
  const { rerender } = render(<CalmChatWindow {...props} model={'openrouter/free'} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Explain plants' } });
  rerender(<CalmChatWindow {...props} model={id} />);
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(getAiResponse).toHaveBeenCalledWith('Explain plants', files, false, id, false, undefined, expect.any(AbortSignal)));
});

it('shows the safe structured quota/unavailable message for an OpenRouter chat model', async () => {
  const message = 'This free model is unavailable because its quota has been reached. Please try another model.';
  vi.mocked(getAiResponse).mockRejectedValueOnce(Object.assign(new Error('Please try another model.'), {
    errorType: 'model_unavailable',
    originalMessage: message,
  }));
  const files = [{ id: 'doc-1', name: 'notes.txt', type: 'TXT' as const, content: '', size: 1 }];
  render(<CalmChatWindow files={files} model={'google/gemma-4-31b-it:free'}
    onModelChange={vi.fn()} levelUpEnabled={false} onToggleLevelUp={vi.fn()} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Explain plants' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  expect(await screen.findByText(message, {}, { timeout: 5000 })).toBeVisible();
  expect(screen.queryByText(/I'm having trouble connecting/)).not.toBeInTheDocument();
});

it('shows one badge per document without discarding chunk references from chat history', () => {
  const sources = [0, 1, 2].map(chunk_index => ({ title: 'notes.txt', document_id: 'doc-1', chunk_index }));
  const history = JSON.stringify([{
    id: 'ai-1', sender: 'ai', text: '', timestamp: 1, sources,
  }]);
  vi.mocked(localStorage.getItem).mockReturnValueOnce(history);
  const files = [{ id: 'doc-1', name: 'notes.txt', type: 'TXT' as const, content: '', size: 1 }];
  render(<CalmChatWindow files={files} model={'openrouter/free'}
    onModelChange={vi.fn()} levelUpEnabled={false} onToggleLevelUp={vi.fn()} />);

  expect(screen.getAllByTitle('notes.txt')).toHaveLength(1);
  expect(screen.queryByText(/\(p\./)).not.toBeInTheDocument();
  expect(localStorage.setItem).toHaveBeenCalledWith(conversationKey('user-1', undefined, files), history);
});

it('keeps same-name documents distinct and selects their icons by document ID', () => {
  const files = [
    { id: 'doc-1', name: 'notes.txt', type: 'PDF' as const, content: '', size: 1 },
    { id: 'doc-2', name: 'notes.txt', type: 'TXT' as const, content: '', size: 1 },
  ];
  vi.mocked(localStorage.getItem).mockReturnValueOnce(JSON.stringify([{
    id: 'ai-1', sender: 'ai', text: '', timestamp: 1,
    sources: [
      { title: 'notes.txt', document_id: 'doc-1' },
      { title: 'notes.txt', document_id: 'doc-2' },
      { title: 'notes.txt', document_id: 'doc-2' },
    ],
  }]));
  render(<CalmChatWindow files={files} model={'openrouter/free'}
    onModelChange={vi.fn()} levelUpEnabled={false} onToggleLevelUp={vi.fn()} />);

  const badges = screen.getAllByTitle('notes.txt');
  expect(badges).toHaveLength(2);
  expect(within(badges[0]).getByTestId('file-icon')).toHaveTextContent('PDF');
  expect(within(badges[1]).getByTestId('file-icon')).toHaveTextContent('TXT');
});

it('keeps real pages distinct and deduplicates legacy references by title and page', () => {
  vi.mocked(localStorage.getItem).mockReturnValueOnce(JSON.stringify([{
    id: 'ai-1', sender: 'ai', text: '', timestamp: 1,
    sources: [
      { title: 'book.pdf', document_id: 'doc-1', page: 1 },
      { title: 'book.pdf', document_id: 'doc-1', page: 1 },
      { title: 'book.pdf', document_id: 'doc-1', page: 2 },
      'legacy.txt',
      { title: 'legacy.txt' },
      { title: 'legacy.txt', page: 3 },
      { title: 'legacy.txt', page: 3 },
    ],
  }]));
  const files = [
    { id: 'legacy', name: 'legacy.txt', type: 'TXT' as const, content: '', size: 1 },
    { id: 'doc-1', name: 'book.pdf', type: 'PDF' as const, content: '', size: 1 },
  ];
  render(<CalmChatWindow files={files} model={'openrouter/free'}
    onModelChange={vi.fn()} levelUpEnabled={false} onToggleLevelUp={vi.fn()} />);

  expect(screen.getAllByTitle('book.pdf (p. 1)')).toHaveLength(1);
  expect(screen.getAllByTitle('book.pdf (p. 2)')).toHaveLength(1);
  expect(screen.getAllByTitle('legacy.txt')).toHaveLength(1);
  expect(screen.getAllByTitle('legacy.txt (p. 3)')).toHaveLength(1);
  expect(within(screen.getByTitle('legacy.txt')).getByTestId('file-icon')).toHaveTextContent('TXT');
});

it('opens a cited source at its referenced page', async () => {
  const files = [{ id: 'doc-1', name: 'notes.pdf', type: 'PDF' as const, content: '', size: 1 }];
  vi.mocked(getAiResponse).mockResolvedValueOnce({
    blocks: [{ type: 'text', value: 'Grounded claim.' }],
    suggestions: [],
    sources: [{ title: 'notes.pdf', document_id: 'doc-1', page: 7 }],
  });
  const onSourceClick = vi.fn();
  render(<CalmChatWindow files={files} model={'openrouter/free'}
    onModelChange={vi.fn()} levelUpEnabled={false} onToggleLevelUp={vi.fn()}
    onSourceClick={onSourceClick} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), { target: { value: 'Explain plants' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  const citation = await screen.findByRole('button', { name: /notes\.pdf \(p\. 7\)/ });
  fireEvent.click(citation);
  expect(onSourceClick).toHaveBeenCalledWith(expect.objectContaining({
    document_id: 'doc-1', page: 7,
  }));
});

const contextFiles = [
  { id: 'doc-1', name: 'notes.txt', type: 'TXT' as const, content: 'Source text is not conversation', size: 1 },
];
const contextProps = {
  files: contextFiles, model: 'openrouter/free', onModelChange: vi.fn(),
  levelUpEnabled: false, onToggleLevelUp: vi.fn(),
};

it('withholds excerpts from unavailable documents and replaced versions', async () => {
  vi.mocked(getAiResponse).mockResolvedValueOnce({
    suggestions: [], blocks: [{ type: 'text', value: 'Earlier response' }],
    sources: [
      { document_id: 'deleted', title: 'Old file', quote: 'Deleted passage' },
      { document_id: 'doc-1', title: 'Earlier edition', source_version: 'v1', quote: 'Obsolete passage' },
    ],
  });
  render(<CalmChatWindow {...contextProps} files={[{ ...contextFiles[0], sourceVersion: 'v2' }]} />);
  await sendQuestion('Explain plants');
  expect(await screen.findByText('Earlier response')).toBeVisible();
  expect(screen.queryByText(/Deleted passage|Obsolete passage|Old file|Earlier edition/)).toBeNull();
});

it('counts distinct cited versions, excluding unused evidence and stale matches from overview scope', async () => {
  const files = ['Report', 'Correction', 'Trial'].map(name => ({
    id: name, name, sourceVersion: 'current', type: 'TXT' as const, content: '', size: 1,
  }));
  vi.mocked(getAiResponse).mockResolvedValueOnce({
    status: 'partial', suggestions: [],
    blocks: [{ type: 'text', value: 'Some findings.', citation_ids: ['a', 'b', 'c'] }],
    sources: ['Report', 'Report', 'Correction', 'Trial'].map((title, i) => ({
      title, document_id: title, source_version: i === 2 ? 'old' : 'current', evidence_id: 'abcd'[i],
    })),
  });
  render(<CalmChatWindow {...contextProps} files={files} />);
  await sendQuestion('Give me an overview');
  fireEvent.click(screen.getByText('Partial answer · 1 of 3 selected sources cited'));
  expect(screen.getByText('Report · Cited')).toBeVisible();
  expect(screen.getByText('Correction · Not cited')).toBeVisible();
  expect(screen.getByText('Trial · Not cited')).toBeVisible();
  expect(screen.getByText(/Selected passages/)).toBeVisible();
});

it('pairs each claim with its own clickable quote, including multiple passages on one page', async () => {
  const sources = ['Leaves absorb light.', 'Roots absorb water.'].map((quote, index) => ({
    title: 'notes.pdf', document_id: 'doc-1', source_version: 'v2', page_index: 4, page_label: 'iv',
    evidence_id: `E${index + 1}`, quote,
  }));
  const blocks = [
    { type: 'text' as const, value: 'Roots take up water.', citation_ids: ['E2'] },
    { type: 'text' as const, value: 'Plants need both light and water.', citation_ids: ['E1', 'E2'] },
  ];
  vi.mocked(getAiResponse).mockResolvedValueOnce({ blocks, sources, suggestions: [], status: 'answered' });
  const onSourceClick = vi.fn();
  const onSaveNote = vi.fn();
  render(<CalmChatWindow {...contextProps} files={[{ ...contextFiles[0], sourceVersion: 'v2' }]} onSourceClick={onSourceClick} onSaveNote={onSaveNote} />);
  await sendQuestion('What do plants need?');
  const first = within(await screen.findByRole('group', { name: 'Claim 1' }));
  expect(first.getByText(blocks[0].value)).toBeVisible();
  expect(first.queryByText(sources[0].quote)).toBeNull();
  fireEvent.click(first.getByRole('button', { name: /notes\.pdf \(p\. iv\).*Roots absorb water/ }));
  expect(onSourceClick).toHaveBeenCalledWith(sources[1]);
  const second = within(screen.getByRole('group', { name: 'Claim 2' }));
  expect(second.getByText(blocks[1].value)).toBeVisible();
  expect(second.getByText(sources[0].quote)).toBeVisible();
  expect(second.getByText(sources[1].quote)).toBeVisible();
  fireEvent.click(second.getByRole('button', { name: /Leaves absorb light/ }));
  expect(onSourceClick).toHaveBeenLastCalledWith(sources[0]);
  expect(screen.getAllByRole('button', { name: /notes\.pdf/ })).toHaveLength(3);
  fireEvent.click(screen.getByRole('button', { name: 'Save to note' }));
  expect(onSaveNote).toHaveBeenCalledWith(expect.objectContaining({ sender: 'ai', blocks, sources }));
});

it('keeps prior evidence distinct without inventing a claim mapping or a note action', async () => {
  vi.mocked(localStorage.getItem).mockReturnValueOnce(JSON.stringify([{
    id: 'ai-old', text: 'Older answer.', sender: 'ai', timestamp: 1,
    sources: ['First passage.', 'Second passage.'].map((quote, index) => ({
      title: 'notes.txt', document_id: 'doc-1', page: 3, evidence_id: `E${index + 1}`, quote,
    })),
  }]));
  render(<CalmChatWindow {...contextProps} onSourceClick={vi.fn()} />);
  expect(await screen.findByText('Older answer.')).toBeVisible();
  expect(screen.getByRole('button', { name: /First passage/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: /Second passage/ })).toBeEnabled();
  expect(screen.queryByRole('group', { name: 'Claim 1' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Save to note' })).toBeNull();
});

it('offers Save to note for completed legacy answers only, excluding errors and abstentions', async () => {
  const onSaveNote = vi.fn();
  render(<CalmChatWindow {...contextProps} onSaveNote={onSaveNote} />);
  vi.mocked(getAiResponse).mockRejectedValueOnce(new Error('Offline'));
  await sendQuestion('First question');
  vi.mocked(getAiResponse).mockResolvedValueOnce({
    blocks: [{ type: 'text', value: 'No evidence.' }], sources: [], suggestions: [], status: 'insufficient_evidence',
  });
  await sendQuestion('Second question');
  expect(screen.queryByRole('button', { name: 'Save to note' })).toBeNull();
  await sendQuestion('Third question');
  fireEvent.click(screen.getByRole('button', { name: 'Save to note' }));
  expect(onSaveNote).toHaveBeenCalledWith(expect.objectContaining({
    blocks: [{ type: 'text', value: 'Plants use sunlight.' }],
  }));
});

it('keeps the draft across Learn and Chat and opens Chat when sending', async () => {
  const takeaways = vi.fn();
  render(<CalmChatWindow {...contextProps} onTakeawaysClick={takeaways} />);
  fireEvent.click(screen.getByRole('button', { name: 'Takeaways' }));
  expect(takeaways).toHaveBeenCalledWith(contextFiles[0]);
  const draft = screen.getByRole('textbox', { name: 'Your question' });
  fireEvent.change(draft, { target: { value: 'Explain roots' } });
  fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
  fireEvent.click(screen.getByRole('button', { name: 'Learn Tab' }));
  expect(draft).toHaveValue('Explain roots');
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  expect(await screen.findByText('Explain roots')).toBeVisible();
});

it.each(['Quiz', 'Flashcards'])('uses the chosen source for %s and skips the picker with one source', tool => {
  const second = { ...contextFiles[0], id: 'doc-2', name: 'Chapter 2.txt' };
  const generate = vi.fn();
  const props = { ...contextProps, onQuizClick: generate, onFlashcardsClick: generate };
  const { rerender } = render(<CalmChatWindow {...props} files={[...contextFiles, second]} />);
  fireEvent.click(screen.getByRole('button', { name: tool }));
  expect(generate).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: second.name }));
  expect(generate).toHaveBeenCalledWith(second);
  expect(screen.queryByRole('dialog')).toBeNull();
  rerender(<CalmChatWindow {...props} />);
  fireEvent.click(screen.getByRole('button', { name: tool }));
  expect(generate).toHaveBeenLastCalledWith(contextFiles[0]);
});

it('does not display or save the previous account conversation after switching users', async () => {
  const { rerender } = render(<CalmChatWindow {...contextProps} />);
  await sendQuestion('Private question');
  vi.mocked(localStorage.setItem).mockClear();
  auth.userId = 'user-2';
  rerender(<CalmChatWindow {...contextProps} />);
  expect(screen.queryByText('Private question')).toBeNull();
  expect(localStorage.setItem).not.toHaveBeenCalledWith(conversationKey('user-2', undefined, contextFiles), expect.stringContaining('Private question'));
});

function startQuestion(question: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), { target: { value: question } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
}

async function sendQuestion(question: string) {
  startQuestion(question);
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Model' })).toBeEnabled());
}


it('sends non-default study style with the same selected sources and persists it per owner', async () => {
  const values = new Map<string, string>();
  vi.mocked(localStorage.getItem).mockImplementation(key => values.get(key) ?? null);
  vi.mocked(localStorage.setItem).mockImplementation((key, value) => { values.set(key, value); });
  vi.mocked(localStorage.removeItem).mockImplementation(key => { values.delete(key); });
  try {
    const { unmount } = render(<CalmChatWindow {...contextProps} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Study settings' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Study settings' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Study mode' }), { target: { value: 'learning_guide' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Answer length' }), { target: { value: 'detailed' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Custom instructions' }), {
      target: { value: '  Use a worked example.  ' },
    });
    await sendQuestion('Explain plants');
    expect(getAiResponse).toHaveBeenLastCalledWith(
      'Explain plants', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal),
      { studyMode: 'learning_guide', answerLength: 'detailed', customInstructions: 'Use a worked example.' },
    );
    expect(values.get('chatStyle:v1:user-1')).toBe(JSON.stringify({
      studyMode: 'learning_guide', answerLength: 'detailed', customInstructions: 'Use a worked example.',
    }));
    unmount();

    auth.userId = 'user-2';
    const other = render(<CalmChatWindow {...contextProps} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Study settings' })).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Study settings' })).toHaveAttribute('data-active', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Study settings' }));
    expect(screen.getByRole('combobox', { name: 'Study mode' })).toHaveValue('default');
    expect(screen.getByRole('textbox', { name: 'Custom instructions' })).toHaveValue('');
    other.unmount();

    auth.userId = 'user-1';
    render(<CalmChatWindow {...contextProps} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Study settings' })).toHaveAttribute('data-active', 'true'));
    fireEvent.click(screen.getByRole('button', { name: 'Study settings' }));
    expect(screen.getByRole('combobox', { name: 'Study mode' })).toHaveValue('learning_guide');
    expect(screen.getByRole('combobox', { name: 'Answer length' })).toHaveValue('detailed');
    expect(screen.getByRole('textbox', { name: 'Custom instructions' })).toHaveValue('Use a worked example.');
  } finally {
    auth.userId = 'user-1';
    vi.mocked(localStorage.getItem).mockReset();
    vi.mocked(localStorage.setItem).mockReset();
    vi.mocked(localStorage.removeItem).mockReset();
  }
});

it('discloses when a study style change cannot persist in browser storage', async () => {
  render(<CalmChatWindow {...contextProps} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Study settings' })).toBeInTheDocument());
  vi.mocked(localStorage.setItem).mockImplementationOnce(() => { throw new Error('Blocked'); });
  fireEvent.click(screen.getByRole('button', { name: 'Study settings' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Study mode' }), { target: { value: 'socratic' } });
  expect(await screen.findByRole('status')).toHaveTextContent(/only to this conversation/i);
});

describe('tutor actions', () => {
  it.each(['answer', 'error'])('stops the current request and ignores a late %s during the next turn', async outcome => {
    vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', 'true');
    let finish!: () => void;
    vi.mocked(getAiResponse).mockImplementationOnce(() => new Promise((resolve, reject) => {
      finish = () => outcome === 'answer'
        ? resolve({ blocks: [{ type: 'text', value: 'Late answer' }], sources: [], suggestions: [] })
        : reject(new Error('Stopped'));
    }));
    let complete!: () => void;
    vi.mocked(getAiResponse).mockImplementationOnce(() => new Promise(resolve => {
      complete = () => resolve({ blocks: [{ type: 'text', value: 'Fresh answer' }], sources: [], suggestions: [] });
    }));
    render(<CalmChatWindow {...contextProps} />);
    startQuestion('Stopped question');
    const signal = vi.mocked(getAiResponse).mock.calls[0][6];
    fireEvent.click(screen.getByRole('button', { name: /Stop response/ }));
    expect(signal?.aborted).toBe(true);
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveFocus();
    expect(screen.getByText('Stopped question')).toBeVisible();
    expect(screen.queryByLabelText('Writing an answer')).toBeNull();
    startQuestion('Fresh question');
    await act(async () => finish());
    expect(screen.getByRole('textbox', { name: 'Your question' })).toBeDisabled();
    expect(screen.getByLabelText('Writing an answer')).toBeVisible();
    await act(async () => complete());
    expect(await screen.findByText('Fresh answer')).toBeVisible();
    expect(screen.queryByText(/Late answer|trouble connecting/)).toBeNull();
    await sendQuestion('Follow up');
    expect(vi.mocked(getAiResponse).mock.calls[2][5]).toEqual({ userId: 'user-1', questions: ['Fresh question'] });
  });

  it('aborts an active chat request on unmount', () => {
    vi.mocked(getAiResponse).mockImplementationOnce(() => new Promise(() => {}));
    const { unmount } = render(<CalmChatWindow {...contextProps} />);
    startQuestion('Unfinished question');
    const signal = vi.mocked(getAiResponse).mock.calls[0][6];
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it('uses the selected model and shows the provider error for the chosen document', async () => {
    const other = { ...contextFiles[0], id: 'other', name: 'other.txt' };
    const model = 'google/gemma-4-31b-it:free';
    vi.mocked(getAiSummary).mockRejectedValueOnce(Object.assign(new Error('Retry'), {
      errorType: 'model_overload', originalMessage: 'The free model is busy.',
    }));
    render(<CalmChatWindow {...contextProps} model={model} files={[...contextFiles, other]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Summary' }));
    fireEvent.click(screen.getByRole('button', { name: /A Document/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: other.name }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The free model is busy.');
    expect(getAiSummary).toHaveBeenCalledWith('document', other, model, expect.any(AbortSignal));
  });

  it('discards a stopped summary without adding it to the next chat turn', async () => {
    let complete!: () => void;
    vi.mocked(getAiSummary).mockImplementationOnce(() => new Promise(resolve => {
      complete = () => resolve({ blocks: [{ type: 'text', value: 'Late summary' }] });
    }));
    render(<CalmChatWindow {...contextProps} />);
    fireEvent.click(screen.getByRole('button', { name: 'Summary' }));
    fireEvent.click(screen.getByRole('button', { name: /A Document/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'notes.txt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop response' }));
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    await sendQuestion('After summary');
    await act(async () => complete());
    expect(await screen.findByText('Plants use sunlight.')).toBeVisible();
    expect(screen.queryByText('Late summary')).toBeNull();
  });

  it('retries the original failed question directly and allows a separate edited turn', async () => {
    vi.mocked(getAiResponse).mockRejectedValueOnce(new Error('Offline'));
    render(<CalmChatWindow {...contextProps} />);
    await sendQuestion('Original question');
    expect(await screen.findByRole('alert')).toHaveTextContent(/trouble connecting/);
    const draft = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(draft, { target: { value: 'Unsent draft' } });
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    expect(await screen.findByText('Plants use sunlight.')).toBeVisible();
    expect(vi.mocked(getAiResponse).mock.calls[1][0]).toBe('Original question');
    expect(draft).toHaveValue('Unsent draft');
    fireEvent.change(draft, { target: { value: '' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit question' })[0]);
    expect(draft).toHaveFocus();
    expect(draft).toHaveValue('Original question');
    expect(getAiResponse).toHaveBeenCalledTimes(2);
    await sendQuestion('Edited question');
    expect(screen.getAllByText('Original question')[0]).toBeVisible();
    expect(vi.mocked(getAiResponse).mock.calls[2][0]).toBe('Edited question');
  });

  it('copies only the answer blocks and reports clipboard failure and recovery', async () => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error('Denied')).mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      vi.mocked(getAiResponse).mockResolvedValueOnce({
        blocks: [{ type: 'text', value: 'Example' }, { type: 'code', value: 'x = 3' }],
        sources: ['Private source'], suggestions: [{ displayText: 'More', query: 'A follow up' }],
      });
      render(<CalmChatWindow {...contextProps} />);
      await sendQuestion('Question');
      const copy = screen.getByRole('button', { name: 'Copy response' });
      fireEvent.click(copy);
      expect(await screen.findByRole('alert')).toHaveTextContent(/could not copy/i);
      fireEvent.click(copy);
      expect(await screen.findByText(/Response copied/i)).toBeVisible();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(writeText).toHaveBeenLastCalledWith('Example\n\nx = 3');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('clears just the confirmed conversation, including search, stored history and recent questions', async () => {
    vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', 'true');
    render(<CalmChatWindow {...contextProps} spaceId="study" />);
    await sendQuestion('Previous question');
    fireEvent.click(screen.getByRole('button', { name: 'Search conversation' }));
    const open = screen.getByRole('button', { name: 'Clear chat history' });
    fireEvent.click(open);
    const cancel = within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveFocus();
    fireEvent.click(cancel);
    expect(screen.getByText('Previous question')).toBeVisible();
    expect(localStorage.removeItem).not.toHaveBeenCalled();
    fireEvent.click(open);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear history' }));
    expect(localStorage.removeItem).toHaveBeenCalledExactlyOnceWith(conversationKey('user-1', 'study', contextFiles));
    expect(screen.queryByText('Previous question')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Search conversation' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveFocus();
    await sendQuestion('Next question');
    expect(vi.mocked(getAiResponse).mock.calls[1][5]).toBeUndefined();
  });

  it('keeps the conversation and reports when browser storage refuses deletion', async () => {
    render(<CalmChatWindow {...contextProps} />);
    await sendQuestion('Keep me');
    vi.mocked(localStorage.removeItem).mockImplementationOnce(() => { throw new Error('Blocked'); });
    fireEvent.click(screen.getByRole('button', { name: 'Clear chat history' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear history' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/could not clear/i);
    expect(screen.getByText('Keep me')).toBeInTheDocument();
  });
});

describe('pending questions', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('cancels a scheduled send on unmount', async () => {
    const onQuestionSent = vi.fn();
    const { unmount } = render(<CalmChatWindow {...contextProps} pendingQuestion="Canceled" onQuestionSent={onQuestionSent} />);
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(getAiResponse).not.toHaveBeenCalled();
    expect(onQuestionSent).not.toHaveBeenCalled();
  });

  it('cancels a replaced question and uses the latest send context and callback', async () => {
    const staleCallback = vi.fn();
    const onQuestionSent = vi.fn();
    const { rerender } = render(<CalmChatWindow {...contextProps} pendingQuestion="Old" onQuestionSent={staleCallback} />);
    const files = [{ ...contextFiles[0], id: 'doc-2' }];
    rerender(<CalmChatWindow {...contextProps} files={files} model={'google/gemma-4-31b-it:free'}
      levelUpEnabled pendingQuestion="New" onQuestionSent={onQuestionSent} />);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(getAiResponse).toHaveBeenCalledExactlyOnceWith('New', files, false, 'google/gemma-4-31b-it:free', true, undefined, expect.any(AbortSignal));
    expect(staleCallback).not.toHaveBeenCalled();
    expect(onQuestionSent).toHaveBeenCalledOnce();
  });

  it('refreshes send context and callback even when the pending question is unchanged', async () => {
    const staleCallback = vi.fn();
    const onQuestionSent = vi.fn();
    const { rerender } = render(<CalmChatWindow {...contextProps} pendingQuestion="Same" onQuestionSent={staleCallback} />);
    const files = [{ ...contextFiles[0], id: 'doc-2' }];
    rerender(<CalmChatWindow {...contextProps} files={files} model={'google/gemma-4-31b-it:free'}
      levelUpEnabled pendingQuestion="Same" onQuestionSent={onQuestionSent} />);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(getAiResponse).toHaveBeenCalledExactlyOnceWith('Same', files, false, 'google/gemma-4-31b-it:free', true, undefined, expect.any(AbortSignal));
    expect(staleCallback).not.toHaveBeenCalled();
    expect(onQuestionSent).toHaveBeenCalledOnce();
  });

  it('cancels a scheduled question when the parent clears it', async () => {
    const onQuestionSent = vi.fn();
    const { rerender } = render(<CalmChatWindow {...contextProps} pendingQuestion="Canceled" onQuestionSent={onQuestionSent} />);
    rerender(<CalmChatWindow {...contextProps} pendingQuestion="" onQuestionSent={onQuestionSent} />);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(getAiResponse).not.toHaveBeenCalled();
    expect(onQuestionSent).not.toHaveBeenCalled();
  });

  it('does not resend on loading or callback changes, and allows the same question after it is cleared', async () => {
    const onQuestionSent = vi.fn();
    const { rerender } = render(<StrictMode><CalmChatWindow {...contextProps}
      pendingQuestion="Repeat" onQuestionSent={onQuestionSent} /></StrictMode>);
    await act(() => vi.advanceTimersByTimeAsync(300));
    const nextCallback = vi.fn();
    rerender(<StrictMode><CalmChatWindow {...contextProps} pendingQuestion="Repeat" onQuestionSent={nextCallback} /></StrictMode>);
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(getAiResponse).toHaveBeenCalledTimes(1);
    expect(onQuestionSent).toHaveBeenCalledOnce();
    expect(nextCallback).not.toHaveBeenCalled();
    rerender(<StrictMode><CalmChatWindow {...contextProps} pendingQuestion="" /></StrictMode>);
    rerender(<StrictMode><CalmChatWindow {...contextProps} pendingQuestion="Repeat" onQuestionSent={nextCallback} /></StrictMode>);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(getAiResponse).toHaveBeenCalledTimes(2);
    expect(nextCallback).toHaveBeenCalledOnce();
  });

  it('clears an auto-sent pending question while keeping a separate draft', async () => {
    const { unmount } = render(<CalmChatWindow {...contextProps} pendingQuestion="From Studio" />);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue('');
    unmount();
    render(<CalmChatWindow {...contextProps} pendingQuestion="Another" />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), { target: { value: 'Keep me' } });
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue('Keep me');
    expect(getAiResponse).toHaveBeenLastCalledWith('Another', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
  });

  it('waits for an active request before sending a new pending question', async () => {
    let complete!: (response: Awaited<ReturnType<typeof getAiResponse>>) => void;
    vi.mocked(getAiResponse).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const onQuestionSent = vi.fn();
    const { rerender } = render(<CalmChatWindow {...contextProps} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), { target: { value: 'First' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    rerender(<CalmChatWindow {...contextProps} pendingQuestion="Next" onQuestionSent={onQuestionSent} />);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(getAiResponse).toHaveBeenCalledTimes(1);
    expect(onQuestionSent).not.toHaveBeenCalled();
    await act(async () => { complete({ blocks: [], suggestions: [], sources: [] }); });
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(getAiResponse).toHaveBeenCalledTimes(2);
    expect(getAiResponse).toHaveBeenLastCalledWith('Next', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
    expect(onQuestionSent).toHaveBeenCalledOnce();
  });

  it('treats a question as new after a different pending question replaces it', async () => {
    const { rerender } = render(<CalmChatWindow {...contextProps} pendingQuestion="Again" />);
    await act(() => vi.advanceTimersByTimeAsync(100));
    rerender(<CalmChatWindow {...contextProps} pendingQuestion="Replaced before sending" />);
    rerender(<CalmChatWindow {...contextProps} pendingQuestion="Again" />);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(getAiResponse).toHaveBeenCalledTimes(2);
    expect(getAiResponse).toHaveBeenLastCalledWith('Again', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
  });
});

it('detaches speech recognition handlers before stopping on cleanup, including StrictMode replay', () => {
  const instances: { onresult: unknown; onend: unknown; onerror: unknown; stop: ReturnType<typeof vi.fn> }[] = [];
  vi.stubGlobal('SpeechRecognition', class {
    onresult = null;
    onend = null;
    onerror = null;
    stop = vi.fn(() => {
      expect(this.onresult).toBeNull();
      expect(this.onend).toBeNull();
      expect(this.onerror).toBeNull();
    });
    constructor() { instances.push(this); }
  });
  try {
    const { unmount } = render(<StrictMode><CalmChatWindow {...contextProps} /></StrictMode>);
    expect(instances).toHaveLength(2);
    expect(instances[0].stop).toHaveBeenCalledOnce();
    unmount();
    expect(instances[1].stop).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('clears rendered and persisted history when the final source is removed, without restoring it when sources return', async () => {
  const { rerender } = render(<CalmChatWindow {...contextProps} />);
  await sendQuestion('Discard this conversation');
  expect(screen.getByText('Discard this conversation')).toBeVisible();
  vi.mocked(localStorage.setItem).mockClear();
  rerender(<CalmChatWindow {...contextProps} files={[]} />);
  expect(screen.queryByText('Discard this conversation')).not.toBeInTheDocument();
  expect(localStorage.removeItem).toHaveBeenCalledWith('chatHistory:user-1');
  expect(localStorage.setItem).not.toHaveBeenCalled();
  rerender(<CalmChatWindow {...contextProps} />);
  expect(screen.queryByText('Discard this conversation')).not.toBeInTheDocument();
});

it('deduplicates identical follow-ups while retaining distinct queries with the same display text', () => {
  vi.mocked(localStorage.getItem).mockReturnValueOnce(JSON.stringify([{
    id: 'ai-followups', sender: 'ai', text: '', timestamp: 1,
    followUpSuggestions: [
      { displayText: 'More detail', query: 'Explain roots' },
      { displayText: 'More detail', query: 'Explain roots' },
      { displayText: 'More detail', query: 'Explain leaves' },
    ],
  }]));
  render(<CalmChatWindow {...contextProps} />);
  const suggestions = screen.getAllByRole('button', { name: 'More detail' });
  expect(suggestions).toHaveLength(2);
  fireEvent.click(suggestions[1]);
  expect(getAiResponse).toHaveBeenCalledWith('Explain leaves', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
});

it.each([undefined, 'false', 'TRUE', '1'])('does not collect or send history without exact opt-in (%j)', async flag => {
  vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', flag);
  const { rerender } = render(<CalmChatWindow {...contextProps} />);
  await sendQuestion('Before opt-in');
  await sendQuestion('Still disabled');
  expect(getAiResponse).toHaveBeenLastCalledWith('Still disabled', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
  vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', 'true');
  rerender(<CalmChatWindow {...contextProps} />);
  await sendQuestion('After opt-in');
  expect(getAiResponse).toHaveBeenLastCalledWith('After opt-in', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
  await sendQuestion('Opted-in follow-up');
  expect(getAiResponse).toHaveBeenLastCalledWith('Opted-in follow-up', contextFiles, false, 'openrouter/free', false,
    { userId: 'user-1', questions: ['After opt-in'] }, expect.any(AbortSignal));
});

describe('opt-in question context', () => {
beforeEach(() => vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', 'true'));

it('sends only completed prior user questions, excluding restored messages and failed requests, retaining the latest three', async () => {
  vi.mocked(localStorage.getItem).mockReturnValueOnce(JSON.stringify([
    { id: 'old-user', sender: 'user', text: 'Unscoped stored question', timestamp: 1 },
    { id: 'old-ai', sender: 'ai', text: 'Unscoped answer', timestamp: 2 },
  ]));
  render(<CalmChatWindow {...contextProps} />);
  expect(screen.getByText('Unscoped stored question')).toBeVisible();
  await sendQuestion('First question');
  expect(getAiResponse).toHaveBeenLastCalledWith('First question', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
  vi.mocked(getAiResponse).mockRejectedValueOnce(new Error('Synthetic failure'));
  await sendQuestion('Failed question');
  await sendQuestion('Second question');
  expect(getAiResponse).toHaveBeenLastCalledWith('Second question', contextFiles, false, 'openrouter/free', false, { userId: 'user-1', questions: ['First question'] }, expect.any(AbortSignal));
  await sendQuestion('Third question');
  await sendQuestion('Fourth question');
  await sendQuestion('Fifth question');
  expect(getAiResponse).toHaveBeenLastCalledWith('Fifth question', contextFiles, false, 'openrouter/free', false,
    { userId: 'user-1', questions: ['Second question', 'Third question', 'Fourth question'] }, expect.any(AbortSignal));
});

it('never includes the current question in its own history even when repeated', async () => {
  render(<CalmChatWindow {...contextProps} />);
  await sendQuestion('Repeat question');
  await sendQuestion('Other question');
  await sendQuestion('Repeat question');
  expect(getAiResponse).toHaveBeenLastCalledWith('Repeat question', contextFiles, false, 'openrouter/free', false, { userId: 'user-1', questions: ['Other question'] }, expect.any(AbortSignal));
});

it('canonicalizes exact document IDs as a set without using file text or order', async () => {
  const secondFile = { ...contextFiles[0], id: 'doc-2' };
  const files = [...contextFiles, secondFile];
  const { rerender } = render(<CalmChatWindow {...contextProps} files={files} />);
  await sendQuestion('First question');
  const reordered = [secondFile, { ...contextFiles[0], content: 'Changed source text' }, secondFile];
  rerender(<CalmChatWindow {...contextProps} files={reordered} />);
  await sendQuestion('Second question');
  expect(getAiResponse).toHaveBeenLastCalledWith('Second question', reordered, false, 'openrouter/free', false, { userId: 'user-1', questions: ['First question'] }, expect.any(AbortSignal));
});

it.each(['sources', 'user', 'empty sources', 'signed out'])('clears context on %s changes, including away and back', async change => {
  const { rerender } = render(<CalmChatWindow {...contextProps} />);
  await sendQuestion('Before change');
  let files = contextFiles;
  if (change === 'sources') files = [{ ...contextFiles[0], id: 'doc-2' }];
  if (change === 'empty sources') files = [];
  if (change === 'user') auth.userId = 'user-2';
  if (change === 'signed out') auth.isSignedIn = false;
  rerender(<CalmChatWindow {...contextProps} files={files} />);
  Object.assign(auth, { userId: 'user-1', isSignedIn: true });
  rerender(<CalmChatWindow {...contextProps} />);
  await sendQuestion('After return');
  expect(getAiResponse).toHaveBeenLastCalledWith('After return', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
});

it.each([
  { isLoaded: false, isSignedIn: true, userId: 'user-1' },
  { isLoaded: true, isSignedIn: false, userId: 'user-1' },
  { isLoaded: true, isSignedIn: true, userId: null },
  { isLoaded: true, isSignedIn: true, userId: '' },
])('does not collect questions without reliable authenticated identity (%j)', async identity => {
  Object.assign(auth, identity);
  const { rerender } = render(<CalmChatWindow {...contextProps} />);
  await sendQuestion('Unscoped first');
  await sendQuestion('Unscoped second');
  expect(getAiResponse).toHaveBeenLastCalledWith('Unscoped second', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
  Object.assign(auth, { isLoaded: true, isSignedIn: true, userId: 'user-1' });
  rerender(<CalmChatWindow {...contextProps} />);
  await sendQuestion('Signed in question');
  expect(getAiResponse).toHaveBeenLastCalledWith('Signed in question', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
});

it('does not collect history for empty document IDs', async () => {
  const files = [{ ...contextFiles[0], id: '' }];
  render(<CalmChatWindow {...contextProps} files={files} />);
  await sendQuestion('First unscoped');
  await sendQuestion('Second unscoped');
  expect(getAiResponse).toHaveBeenLastCalledWith('Second unscoped', files, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
});

it.each(['sources', 'user'])('does not append a late response after %s changes away and back', async change => {
  let complete!: (response: Awaited<ReturnType<typeof getAiResponse>>) => void;
  vi.mocked(getAiResponse).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  const { rerender } = render(<CalmChatWindow {...contextProps} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), { target: { value: 'Late question' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  expect(getAiResponse).toHaveBeenLastCalledWith('Late question', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
  if (change === 'user') auth.userId = 'user-2';
  rerender(<CalmChatWindow {...contextProps} files={change === 'sources' ? [{ ...contextFiles[0], id: 'doc-2' }] : contextFiles} />);
  expect(vi.mocked(getAiResponse).mock.calls[0][6]?.aborted).toBe(true);
  auth.userId = 'user-1';
  rerender(<CalmChatWindow {...contextProps} />);
  await act(async () => { complete({ blocks: [], suggestions: [], sources: [] }); });
  await sendQuestion('New question');
  expect(getAiResponse).toHaveBeenLastCalledWith('New question', contextFiles, false, 'openrouter/free', false, undefined, expect.any(AbortSignal));
});

it('retains a maximum-length question without accepting overlong questions', async () => {
  render(<CalmChatWindow {...contextProps} />);
  const question = 'q'.repeat(2000);
  await sendQuestion(question);
  fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), { target: { value: 'x'.repeat(2001) } });
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Your question' }), { key: 'Enter' });
  expect(getAiResponse).toHaveBeenCalledTimes(1);
  await sendQuestion('Next question');
  expect(getAiResponse).toHaveBeenLastCalledWith('Next question', contextFiles, false, 'openrouter/free', false, { userId: 'user-1', questions: [question] }, expect.any(AbortSignal));
});
});

it('opens the existing Summary tool from Study Tools', async () => {
  render(<CalmChatWindow
    files={[{ id: 'doc-summary', name: 'notes.txt', type: 'TXT', content: '', size: 1 }]}
    model={'openrouter/free'} onModelChange={vi.fn()}
    levelUpEnabled={false} onToggleLevelUp={vi.fn()}
  />);
  fireEvent.click(screen.getByRole('button', { name: 'Summary' }));
  expect(await screen.findByRole('dialog', { name: 'Generate Summary' })).toBeInTheDocument();
});

it('searches inside AI answer blocks, not only user text', async () => {
  vi.mocked(localStorage.getItem).mockImplementation(key => key === 'chat:v2:user-1::[["doc-search",null]]' ? JSON.stringify([{
    id: 'ai-search', text: '', sender: 'ai', timestamp: 1,
    blocks: [{ type: 'text', value: 'Photosynthesis uses light to make sugar.' }],
  }]) : null);
  render(<CalmChatWindow
    files={[{ id: 'doc-search', name: 'notes.txt', type: 'TXT', content: '', size: 1 }]}
    model={'openrouter/free'} onModelChange={vi.fn()}
    levelUpEnabled={false} onToggleLevelUp={vi.fn()}
  />);
  fireEvent.click(await screen.findByRole('button', { name: 'Search conversation' }));
  const search = await screen.findByRole('textbox', { name: 'Search conversation' });
  await waitFor(() => expect(document.querySelector('.chat-message')?.textContent).toContain('Photosynthesis uses light'));
  fireEvent.change(search, { target: { value: 'photosynthesis' } });
  expect(document.querySelector('.chat-message')?.textContent).toContain('Photosynthesis uses light');
  expect(screen.queryByText(/No messages found/)).not.toBeInTheDocument();
});

it('keeps an over-limit draft editable and explains how to recover', () => {
  render(<CalmChatWindow
    files={[{ id: 'doc-limit', name: 'notes.txt', type: 'TXT', content: '', size: 1 }]}
    model={'openrouter/free'} onModelChange={vi.fn()}
    levelUpEnabled={false} onToggleLevelUp={vi.fn()}
  />);
  const question = screen.getByRole('textbox', { name: 'Your question' });
  fireEvent.change(question, { target: { value: 'x'.repeat(2001) } });
  expect(question).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
  expect(screen.getByText('Remove 1 character to send.')).toBeInTheDocument();
  fireEvent.change(question, { target: { value: 'x'.repeat(1999) } });
  expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled();
});

it('shows a one-based page number from page_index on citations', async () => {
  vi.mocked(localStorage.getItem).mockImplementation(key => key === 'chat:v2:user-1::[["doc-source",null]]' ? JSON.stringify([{
    id: 'ai-source', text: '', sender: 'ai', timestamp: 1,
    blocks: [{ type: 'text', value: 'A cited answer.' }],
    sources: [{ title: 'Lecture', document_id: 'doc-source', page_index: 4 }],
  }]) : null);
  render(<CalmChatWindow
    files={[{ id: 'doc-source', name: 'lecture.pdf', type: 'PDF', content: '', size: 1 }]}
    model={'openrouter/free'} onModelChange={vi.fn()}
    levelUpEnabled={false} onToggleLevelUp={vi.fn()}
  />);
  await waitFor(() => expect(document.body.textContent).toContain('Lecture (p. 5)'));
});


it('starts a clean conversation when switching spaces or changing selected files', async () => {
  const { rerender } = render(<CalmChatWindow {...contextProps} spaceId="first" />);
  await sendQuestion('Only in first');
  expect(screen.getByText('Only in first')).toBeVisible();
  rerender(<CalmChatWindow {...contextProps} spaceId="second" />);
  expect(screen.queryByText('Only in first')).toBeNull();
  await sendQuestion('Only in second');
  rerender(<CalmChatWindow {...contextProps} spaceId="second" files={[{ ...contextFiles[0], id: 'another' }]} />);
  expect(screen.queryByText('Only in second')).toBeNull();
});

it('labels unpaginated source links as documents', async () => {
  vi.mocked(getAiResponse).mockResolvedValueOnce({
    blocks: [{ type: 'text', value: 'Notes.' }], suggestions: [],
    sources: [{ title: 'notes.txt', document_id: 'doc-1' }],
  });
  render(<CalmChatWindow {...contextProps} onSourceClick={vi.fn()} />);
  await sendQuestion('Read notes');
  expect(screen.getByRole('button', { name: /notes.txt — open document/ })).toBeEnabled();
});
