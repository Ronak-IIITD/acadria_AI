import { createRef } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AiModel } from '../../types';
import { ChatModelsContext, useChatModels, type ChatModel } from '../../hooks/useChatModels';
import ChatInputArea from '../ChatInputArea';
import ModelSelector from '../ModelSelector';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const catalog: ChatModel[] = [
  { id: AiModel.GEMINI_FLASH, name: 'Google · test-model', is_local: false, description: 'Sent to Google.' },
  { id: AiModel.NEMOTRON_3_5_LIGHTNING, name: 'OpenRouter · NVIDIA', is_local: false, description: 'Sent to OpenRouter.' },
  { id: AiModel.GEMMA_4_31B, name: 'OpenRouter · Gemma', is_local: false, description: 'Sent to OpenRouter.' },
];

const inputProps = {
  input: '', onInputChange: vi.fn(), onSend: vi.fn(), onKeyDown: vi.fn(),
  isLoading: false, disabled: false, placeholder: 'Ask a question',
  selectedModel: AiModel.GEMINI_FLASH, onModelChange: vi.fn(),
  levelUpEnabled: false, onToggleLevelUp: vi.fn(), selectedFiles: [],
  textareaRef: createRef<HTMLTextAreaElement>(),
};

it.each(catalog.slice(1))('selects exact ID $id and discloses provider', ({ id, name }) => {
  const onModelChange = vi.fn();
  const picker = (selectedModel: AiModel) => (
    <ChatModelsContext.Provider value={catalog}>
      <ChatInputArea {...inputProps} onModelChange={onModelChange} selectedModel={selectedModel} />
    </ChatModelsContext.Provider>
  );
  const { rerender } = render(picker(AiModel.GEMINI_FLASH));
  const select = screen.getByRole('combobox', { name: 'Model' });
  expect(select).toHaveValue(AiModel.GEMINI_FLASH);
  expect(screen.getAllByRole('option')).toHaveLength(catalog.length);
  expect(screen.getByRole('option', { name })).toHaveValue(id);
  expect(screen.queryByRole('option', { name: /Local/ })).not.toBeInTheDocument();
  expect(screen.getByText('Sent to Google.')).toBeVisible();
  expect(screen.queryByRole('switch', { name: 'Web Search' })).not.toBeInTheDocument();
  fireEvent.change(select, { target: { value: id } });
  expect(onModelChange).toHaveBeenCalledWith(id);
  rerender(picker(id));
  expect(select).toHaveValue(id);
  expect(screen.getByText('Sent to OpenRouter.')).toBeVisible();
});

it.each(catalog.slice(1))('uses the same catalog for the alternate picker ($id)', ({ id, name }) => {
  const onModelChange = vi.fn();
  render(<ChatModelsContext.Provider value={catalog}>
    <ModelSelector selectedModel={AiModel.GEMINI_FLASH} onModelChange={onModelChange} />
  </ChatModelsContext.Provider>);
  expect(screen.getByRole('option', { name })).toHaveValue(id);
  expect(screen.getAllByRole('option')).toHaveLength(catalog.length);
  fireEvent.change(screen.getByRole('combobox', { name: 'AI Model' }), { target: { value: id } });
  expect(onModelChange).toHaveBeenCalledWith(id);
});

it('filters incompatible, decisions-only, and legacy local model entries', async () => {
  const response = [
    ...catalog, { ...catalog[0], id: 'llama2' }, { ...catalog[0], id: AiModel.PPLX_DECIDER_V1_3 },
    { ...catalog[0], is_local: true }, null,
  ];
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(response)));
  const { result } = renderHook(useChatModels);
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.models).toEqual(catalog);
  expect(result.current.error).toBe(false);
});

it('reports discovery failure and supports retry without inventing a default provider', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(Response.json([])));
  const { result } = renderHook(useChatModels);
  await waitFor(() => expect(result.current.error).toBe(true));
  expect(result.current.models).toEqual([]);
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.error).toBe(false);
  expect(result.current.models).toEqual([]);
});
