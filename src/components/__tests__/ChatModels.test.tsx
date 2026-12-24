import { createRef } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChatModelsContext, useChatModels, type ChatModel } from '../../hooks/useChatModels';
import ChatInputArea from '../ChatInputArea';
import { DEFAULT_CHAT_STYLE, MAX_CUSTOM_INSTRUCTIONS } from '../../lib/chatStyle';
import ModelSelector from '../ModelSelector';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const catalog: ChatModel[] = [
  { id: 'openrouter/free', name: 'OpenRouter · Auto', is_local: false, description: 'Sent to OpenRouter.' },
  { id: 'nvidia/nemotron-3.5-lightning:free', name: 'OpenRouter · NVIDIA', is_local: false, description: 'Sent to OpenRouter.' },
  { id: 'google/gemma-4-31b-it:free', name: 'OpenRouter · Gemma', is_local: false, description: 'Sent to OpenRouter.' },
];

const inputProps = {
  input: '', onInputChange: vi.fn(), onSend: vi.fn(), onKeyDown: vi.fn(),
  isLoading: false, disabled: false, placeholder: 'Ask a question',
  selectedModel: 'openrouter/free', onModelChange: vi.fn(),
  levelUpEnabled: false, onToggleLevelUp: vi.fn(), selectedFiles: [],
  textareaRef: createRef<HTMLTextAreaElement>(),
  styleSettings: DEFAULT_CHAT_STYLE, onStyleChange: vi.fn(),
};

it.each(catalog)('selects exact ID $id and discloses provider', ({ id, name }) => {
  const onModelChange = vi.fn();
  const picker = (selectedModel: string) => (
    <ChatModelsContext.Provider value={catalog}>
      <ChatInputArea {...inputProps} onModelChange={onModelChange} selectedModel={selectedModel} />
    </ChatModelsContext.Provider>
  );
  const { rerender } = render(picker('openrouter/free'));
  const select = screen.getByRole('combobox', { name: 'Model' });
  expect(select).toHaveValue('openrouter/free');
  expect(screen.getAllByRole('option')).toHaveLength(catalog.length);
  expect(screen.getByRole('option', { name })).toHaveValue(id);
  expect(screen.queryByRole('option', { name: /Local/ })).not.toBeInTheDocument();
  expect(screen.getByText('Sent to OpenRouter.')).toBeVisible();
  expect(screen.queryByRole('switch', { name: 'Web Search' })).not.toBeInTheDocument();
  fireEvent.change(select, { target: { value: id } });
  expect(onModelChange).toHaveBeenCalledWith(id);
  rerender(picker(id));
  expect(select).toHaveValue(id);
  expect(screen.getByText('Sent to OpenRouter.')).toBeVisible();
});

it.each(catalog)('uses the same catalog for the alternate picker ($id)', ({ id, name }) => {
  const onModelChange = vi.fn();
  render(<ChatModelsContext.Provider value={catalog}>
    <ModelSelector selectedModel="openrouter/free" onModelChange={onModelChange} />
  </ChatModelsContext.Provider>);
  expect(screen.getByRole('option', { name })).toHaveValue(id);
  expect(screen.getAllByRole('option')).toHaveLength(catalog.length);
  fireEvent.change(screen.getByRole('combobox', { name: 'AI Model' }), { target: { value: id } });
  expect(onModelChange).toHaveBeenCalledWith(id);
});

it('discloses the question history sent for follow-ups when enabled', () => {
  vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', 'true');
  try {
    render(<ChatModelsContext.Provider value={catalog}><ChatInputArea {...inputProps} /></ChatModelsContext.Provider>);
    expect(screen.getByText(/up to 3 recent questions/i)).toBeVisible();
  } finally {
    vi.unstubAllEnvs();
  }
});

it('accepts dynamic free chat IDs and rejects local, legacy, paid, non-chat, and malformed entries', async () => {
  const dynamic = { id: 'z-ai/glm-5.3:free', name: 'GLM', description: 'Sent to OpenRouter.', is_local: false };
  const rejected = [
    { id: 'ollama/qwen3.5:4b', name: 'Ollama', description: 'Local', is_local: true },
    { id: 'openrouter/free', name: 'Local', description: 'Local', is_local: true },
    ...['llama2', 'gemini-flash', 'gemini-pro', 'grok', 'groq', 'paid/model',
        'perplexity/pplx-decider-v1.3:free', 'perplexity/pplx-decider-flash-v1.3:free']
      .map(id => ({ ...dynamic, id })),
    { ...dynamic, name: '  ' }, { ...dynamic, description: '' }, null,
  ];
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json([...catalog, dynamic, ...rejected])));
  const { result } = renderHook(useChatModels);
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.models).toEqual([...catalog, dynamic]);
  expect(result.current.error).toBeNull();
});

it('reports server configuration errors and supports retry without inventing a default model', async () => {
  const message = 'OpenRouter is not configured. Set OPENROUTER_API_KEY on the server.';
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ detail: { error: 'provider_configuration', message } }, { status: 503 }))
    .mockResolvedValueOnce(Response.json([])));
  const { result } = renderHook(useChatModels);
  await waitFor(() => expect(result.current.error).toBe(message));
  expect(result.current.models).toEqual([]);
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.error).toBeNull();
  expect(result.current.models).toEqual([]);
});


it('opens an accessible study settings disclosure and reports style changes', () => {
  const onStyleChange = vi.fn();
  const props = { ...inputProps, onStyleChange };
  const { rerender } = render(<ChatInputArea {...props} />);
  const toggle = screen.getByRole('button', { name: 'Study settings' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveAttribute('data-active', 'false');
  expect(screen.queryByRole('region', { name: 'Study settings' })).toBeNull();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const panel = screen.getByRole('region', { name: 'Study settings' });
  expect(toggle.getAttribute('aria-controls')).toBe(panel.id);
  const mode = within(panel).getByRole('combobox', { name: 'Study mode' });
  const length = within(panel).getByRole('combobox', { name: 'Answer length' });
  expect(mode).toHaveValue('default');
  expect(within(mode).getAllByRole('option').map(option => option.textContent)).toEqual([
    'Default', 'Learning guide', 'Socratic',
  ]);
  expect(length).toHaveValue('standard');
  expect(within(length).getAllByRole('option').map(option => option.textContent)).toEqual([
    'Concise', 'Standard', 'Detailed',
  ]);
  fireEvent.change(mode, { target: { value: 'socratic' } });
  expect(onStyleChange).toHaveBeenLastCalledWith({ ...DEFAULT_CHAT_STYLE, studyMode: 'socratic' });

  rerender(<ChatInputArea {...props} styleSettings={{ ...DEFAULT_CHAT_STYLE, studyMode: 'socratic' }} />);
  fireEvent.change(length, { target: { value: 'concise' } });
  expect(onStyleChange).toHaveBeenLastCalledWith({ ...DEFAULT_CHAT_STYLE, studyMode: 'socratic', answerLength: 'concise' });

  rerender(<ChatInputArea {...props} styleSettings={{ ...DEFAULT_CHAT_STYLE, studyMode: 'socratic', customInstructions: '😀' }} />);
  const custom = within(panel).getByRole('textbox', { name: 'Custom instructions' });
  expect(custom).toHaveValue('😀');
  expect(within(panel).getByText('1 / 400')).toBeVisible();
  expect(within(panel).getByText(/Style preferences only/)).toBeVisible();
  expect(within(panel).getByText(/citations and abstentions stay unchanged/)).toBeVisible();
  expect(toggle).toHaveAttribute('data-active', 'true');
  onStyleChange.mockClear();
  fireEvent.change(custom, { target: { value: 'Use a table.' } });
  expect(onStyleChange).toHaveBeenLastCalledWith({ ...DEFAULT_CHAT_STYLE, studyMode: 'socratic', customInstructions: 'Use a table.' });
  onStyleChange.mockClear();
  fireEvent.change(custom, { target: { value: 'x'.repeat(MAX_CUSTOM_INSTRUCTIONS + 1) } });
  expect(onStyleChange).not.toHaveBeenCalled();
  expect(custom).toHaveAccessibleDescription(/Style preferences only.*400/);
});

it('reports when study settings cannot be saved in the browser', () => {
  render(<ChatInputArea {...inputProps} styleStorageUnavailable />);
  fireEvent.click(screen.getByRole('button', { name: 'Study settings' }));
  expect(screen.getByRole('status')).toHaveTextContent(/only to this conversation/i);
});
