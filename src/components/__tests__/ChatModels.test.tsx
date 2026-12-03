import { createRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { AiModel, isOpenRouterModel } from '../../types';
import ChatInputArea from '../ChatInputArea';
import ModelSelector from '../ModelSelector';

afterEach(cleanup);

const openRouterModels = [
  ['nvidia/nemotron-3.5-lightning:free', 'NVIDIA Nemotron 3.5 Lightning (OpenRouter, Free)'],
  ['google/gemma-4-31b-it:free', 'Google Gemma 4 31B (OpenRouter, Free)'],
];

const inputProps = {
  input: '', onInputChange: vi.fn(), onSend: vi.fn(), onKeyDown: vi.fn(),
  isLoading: false, disabled: false, placeholder: 'Ask a question',
  selectedModel: AiModel.GEMINI_FLASH, onModelChange: vi.fn(),
  levelUpEnabled: false, onToggleLevelUp: vi.fn(), selectedFiles: [],
  useWebSearch: true, onToggleWebSearch: vi.fn(),
  textareaRef: createRef<HTMLTextAreaElement>(),
};

it.each(openRouterModels)('offers and selects exact OpenRouter ID %s in the active picker', (id, label) => {
  const onModelChange = vi.fn();
  const { rerender } = render(<ChatInputArea {...inputProps} onModelChange={onModelChange} />);
  const select = screen.getByRole('combobox', { name: 'Model' });
  expect(select).toHaveValue(AiModel.GEMINI_FLASH);
  expect(screen.getAllByRole('option')).toHaveLength(15);
  expect(screen.getByRole('option', { name: 'LLaMA 2 (Local)' })).toHaveValue('llama2');
  expect(screen.getByRole('option', { name: label })).toHaveValue(id);
  expect(screen.queryByText(/sent to OpenRouter/)).not.toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Web Search' })).toBeEnabled();

  fireEvent.change(select, { target: { value: id } });
  expect(onModelChange).toHaveBeenCalledWith(id);
  rerender(<ChatInputArea {...inputProps} selectedModel={id as AiModel} />);
  expect(select).toHaveValue(id);
  expect(screen.getByText(/Your question and relevant document excerpts are sent to OpenRouter. Web search is unavailable./)).toBeVisible();
  const webSearch = screen.getByRole('switch', { name: 'Web Search' });
  expect(webSearch).toBeDisabled();
  expect(webSearch).toHaveAttribute('aria-checked', 'false');
});

it.each(openRouterModels)('keeps the existing selector compatible with %s', (id, label) => {
  const onModelChange = vi.fn();
  render(<ModelSelector selectedModel={AiModel.GEMINI_FLASH} onModelChange={onModelChange} />);
  expect(screen.getByRole('option', { name: label })).toHaveValue(id);
  fireEvent.change(screen.getByRole('combobox', { name: 'AI Model' }), { target: { value: id } });
  expect(onModelChange).toHaveBeenCalledWith(id);
});

it.each(['active', 'existing'])('shows Decider as Decisions-only and prevents selection in the %s picker', async (picker) => {
  const onModelChange = vi.fn();
  render(picker === 'active'
    ? <ChatInputArea {...inputProps} onModelChange={onModelChange} />
    : <ModelSelector selectedModel={AiModel.GEMINI_FLASH} onModelChange={onModelChange} />);
  const option = screen.getByRole('option', { name: 'Perplexity PPLX Decider v1.3 (Decisions only)' });
  expect(option).toHaveValue('perplexity/pplx-decider-v1.3:free');
  expect(option).toBeDisabled();
  expect(isOpenRouterModel(AiModel.PPLX_DECIDER_V1_3)).toBe(false);
  await userEvent.selectOptions(screen.getByRole('combobox'), option);
  expect(screen.getByRole('combobox')).toHaveValue(AiModel.GEMINI_FLASH);
  expect(onModelChange).not.toHaveBeenCalled();
});
