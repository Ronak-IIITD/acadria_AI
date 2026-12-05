import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AiModel } from '../../types';
import { getAiResponse } from '../../services/geminiService';
import CalmChatWindow from '../CalmChatWindow';

vi.mock('../../services/geminiService', () => ({ getAiResponse: vi.fn(), getAiSummary: vi.fn() }));
vi.mock('../CodeCanvas', () => ({ default: () => null }));
vi.mock('../FileIcon', () => ({ default: ({ type }: { type: string }) => <span data-testid="file-icon">{type}</span> }));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(getAiResponse).mockResolvedValue({ blocks: [{ type: 'text', value: 'Plants use sunlight.' }], suggestions: [], sources: [] });
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('sends the newly selected exact model with web search off, preserving the prior model search preference', async () => {
  const files = [{ id: 'doc-1', name: 'notes.txt', type: 'TXT' as const, content: '', size: 1 }];
  const props = { files, onModelChange: vi.fn(), levelUpEnabled: true, onToggleLevelUp: vi.fn() };
  const { rerender } = render(<CalmChatWindow {...props} model={AiModel.GEMINI_FLASH} />);
  fireEvent.click(screen.getByRole('switch', { name: 'Web Search' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), { target: { value: 'Explain plants' } });

  const model = 'nvidia/nemotron-3.5-lightning:free' as AiModel;
  rerender(<CalmChatWindow {...props} model={model} />);
  expect(screen.queryByPlaceholderText(/web search enabled/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(getAiResponse).toHaveBeenCalledWith('Explain plants', files, false, model, true));
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Model' })).toBeEnabled());

  rerender(<CalmChatWindow {...props} model={AiModel.GEMINI_FLASH} />);
  expect(screen.getByRole('switch', { name: 'Web Search' })).toBeEnabled();
  expect(screen.getByRole('switch', { name: 'Web Search' })).toHaveAttribute('aria-checked', 'true');
  fireEvent.change(screen.getByPlaceholderText(/web search enabled/), { target: { value: 'Explain roots' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(getAiResponse).toHaveBeenLastCalledWith('Explain roots', files, true, AiModel.GEMINI_FLASH, true));
});

it('gives the source-ready empty state a heading and a short labeled composer', () => {
  render(<CalmChatWindow
    files={[{ id: 'doc-ready', name: 'notes.txt', type: 'TXT', content: '', size: 1 }]}
    model={AiModel.GEMINI_FLASH} onModelChange={vi.fn()}
    levelUpEnabled={false} onToggleLevelUp={vi.fn()}
  />);
  expect(screen.getByRole('heading', { name: 'What would you like to learn?' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveAttribute('placeholder', 'Ask about your sources');
  expect(screen.getByText('Your question')).toBeInTheDocument();
});

it('lets a starter prepare a question without making a request until Send', async () => {
  const files = [{ id: 'doc-ready', name: 'notes.txt', type: 'TXT' as const, content: '', size: 1 }];
  render(<CalmChatWindow files={files} model={AiModel.GEMINI_FLASH}
    onModelChange={vi.fn()} levelUpEnabled={false} onToggleLevelUp={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /See the big picture/ }));
  const question = screen.getByRole('textbox', { name: 'Your question' });
  expect(question).toHaveValue('Give me an overview of the most important ideas in my selected sources.');
  expect(question).toHaveFocus();
  expect(getAiResponse).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(getAiResponse).toHaveBeenCalledWith(
    'Give me an overview of the most important ideas in my selected sources.', files, false, AiModel.GEMINI_FLASH, false,
  ));
});

it('opens the real source drawer from the no-source welcome', () => {
  const onOpenSources = vi.fn();
  render(<CalmChatWindow files={[]} model={AiModel.GEMINI_FLASH} onModelChange={vi.fn()}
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
  const { rerender } = render(<CalmChatWindow {...props} model={AiModel.GEMINI_FLASH} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Explain plants' } });
  rerender(<CalmChatWindow {...props} model={id as AiModel} />);
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(getAiResponse).toHaveBeenCalledWith('Explain plants', files, false, id, false));
});

it('does not send a chat request if the Decisions-only model is supplied', () => {
  const files = [{ id: 'doc-1', name: 'notes.txt', type: 'TXT' as const, content: '', size: 1 }];
  render(<CalmChatWindow files={files} model={AiModel.PPLX_DECIDER_V1_3}
    onModelChange={vi.fn()} levelUpEnabled={false} onToggleLevelUp={vi.fn()} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Explain plants' } });
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  expect(getAiResponse).not.toHaveBeenCalled();
});

it('shows the safe structured quota/unavailable message for an OpenRouter chat model', async () => {
  const message = 'This free model is unavailable because its quota has been reached. Please try another model.';
  vi.mocked(getAiResponse).mockRejectedValueOnce(Object.assign(new Error('Please try another model.'), {
    errorType: 'model_unavailable',
    originalMessage: message,
  }));
  const files = [{ id: 'doc-1', name: 'notes.txt', type: 'TXT' as const, content: '', size: 1 }];
  render(<CalmChatWindow files={files} model={AiModel.GEMMA_4_31B}
    onModelChange={vi.fn()} levelUpEnabled={false} onToggleLevelUp={vi.fn()} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Explain plants' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.queryByText(/I'm having trouble connecting/)).not.toBeInTheDocument();
});

it('shows one badge per document without discarding chunk references from chat history', () => {
  const sources = [0, 1, 2].map(chunk_index => ({ title: 'notes.txt', document_id: 'doc-1', chunk_index }));
  const history = JSON.stringify([{
    id: 'ai-1', sender: 'ai', text: '', timestamp: 1, sources,
  }]);
  vi.mocked(localStorage.getItem).mockReturnValueOnce(history);
  const files = [{ id: 'doc-1', name: 'notes.txt', type: 'TXT' as const, content: '', size: 1 }];
  render(<CalmChatWindow files={files} model={AiModel.GEMINI_FLASH}
    onModelChange={vi.fn()} levelUpEnabled={false} onToggleLevelUp={vi.fn()} />);

  expect(screen.getAllByTitle('notes.txt')).toHaveLength(1);
  expect(screen.queryByText(/\(p\./)).not.toBeInTheDocument();
  expect(localStorage.setItem).toHaveBeenCalledWith('chatHistory', history);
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
  render(<CalmChatWindow files={files} model={AiModel.GEMINI_FLASH}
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
  const files = [{ id: 'legacy', name: 'legacy.txt', type: 'TXT' as const, content: '', size: 1 }];
  render(<CalmChatWindow files={files} model={AiModel.GEMINI_FLASH}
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
  render(<CalmChatWindow files={files} model={AiModel.GEMINI_FLASH}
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
