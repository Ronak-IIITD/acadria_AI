import { FC } from 'react';
import { ArrowUp, FileText, Globe, Sparkles } from 'lucide-react';
import { AiModel, isOpenRouterModel } from '../types';
import type { StudyFile } from '../types';

export const MAX_INPUT_LENGTH = 2000;

interface ChatInputAreaProps {
  input: string;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  isLoading: boolean;
  disabled: boolean;
  placeholder: string;
  selectedModel: AiModel;
  onModelChange: (model: AiModel) => void;
  levelUpEnabled: boolean;
  onToggleLevelUp: (enabled: boolean) => void;
  selectedFiles: StudyFile[];
  useWebSearch: boolean;
  onToggleWebSearch: (enabled: boolean) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

const ChatInputArea: FC<ChatInputAreaProps> = ({
  input, onInputChange, onSend, onKeyDown, isLoading, disabled, placeholder,
  selectedModel, onModelChange, levelUpEnabled, onToggleLevelUp, selectedFiles,
  useWebSearch, onToggleWebSearch, textareaRef,
}) => {
  const models = [
    { id: AiModel.GEMINI_FLASH, name: 'Gemini 1.5 Flash' },
    { id: AiModel.GEMINI_PRO, name: 'Gemini 1.5 Pro' },
    { id: AiModel.GEMINI_2_0_FLASH_EXP, name: 'Gemini 2.0 Flash (Exp)' },
    { id: AiModel.GEMINI_2_5_FLASH, name: 'Gemini 2.5 Flash' },
    { id: AiModel.GEMINI_2_5_PRO, name: 'Gemini 2.5 Pro' },
    { id: AiModel.GEMINI_3_PRO, name: 'Gemini 3 Pro (Preview)' },
    { id: AiModel.GROK, name: 'Grok Beta' },
    { id: AiModel.LLAMA3_70B, name: 'Llama 3 70B (Groq)' },
    { id: AiModel.MIXTRAL_8X7B, name: 'Mixtral 8x7B (Groq)' },
    { id: AiModel.GEMMA_7B, name: 'Gemma 7B (Groq)' },
    { id: AiModel.GPT4ALL, name: 'GPT4All (Local)' },
    { id: AiModel.LLAMA2, name: 'LLaMA 2 (Local)' },
    { id: AiModel.NEMOTRON_3_5_LIGHTNING, name: 'NVIDIA Nemotron 3.5 Lightning (OpenRouter, Free)' },
    { id: AiModel.GEMMA_4_31B, name: 'Google Gemma 4 31B (OpenRouter, Free)' },
    { id: AiModel.PPLX_DECIDER_V1_3, name: 'Perplexity PPLX Decider v1.3 (Decisions only)' },
  ];
  const usesOpenRouter = isOpenRouterModel(selectedModel);
  const webSearchEnabled = useWebSearch && !usesOpenRouter;
  const isOverLimit = input.length > MAX_INPUT_LENGTH;
  const isApproachingLimit = !isOverLimit && input.length >= MAX_INPUT_LENGTH * 0.9;
  const limitMessageId = 'study-question-limit';

  return (
    <div className="workspace-composer">
      <div className="workspace-composer-card">
        <div className="workspace-composer-heading">
          <label htmlFor="study-question" className="workspace-question-label">Your question</label>
          {selectedFiles.length > 0 && (
            <span className="workspace-active-sources" title={`Selected: ${selectedFiles.map(file => file.name).join(', ')}`}>
              <FileText size={13} aria-hidden="true" />
              {selectedFiles.length} source{selectedFiles.length !== 1 ? 's' : ''} selected
            </span>
          )}
        </div>
        <textarea id="study-question" ref={textareaRef} value={input}
          onChange={event => onInputChange(event.target.value)} onKeyDown={onKeyDown}
          placeholder={placeholder} aria-label="Your question" rows={2} disabled={disabled || isLoading}
          aria-invalid={isOverLimit} aria-describedby={isOverLimit || isApproachingLimit ? limitMessageId : undefined} />
        <div className="workspace-composer-controls">
          <select aria-label="Model" value={selectedModel}
            onChange={event => onModelChange(event.target.value as AiModel)}
            className="workspace-model-select transition-colors" disabled={isLoading}>
            {models.map(model => (
              <option key={model.id} value={model.id} disabled={model.id === AiModel.PPLX_DECIDER_V1_3}>{model.name}</option>
            ))}
          </select>
          <div className="workspace-composer-options">
            <button role="switch" aria-label="Level Up+" aria-checked={levelUpEnabled}
              onClick={() => onToggleLevelUp(!levelUpEnabled)} disabled={isLoading}
              className="workspace-composer-option transition-colors">
              <Sparkles size={14} aria-hidden="true" /><span>Level Up+</span>
            </button>
            <button role="switch" aria-label="Web Search" aria-checked={webSearchEnabled}
              onClick={() => onToggleWebSearch(!useWebSearch)} disabled={isLoading || usesOpenRouter}
              className="workspace-composer-option transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
              <Globe size={14} aria-hidden="true" /><span>Web Search</span>
            </button>
          </div>
          <button onClick={onSend} aria-label="Send message"
            disabled={isLoading || input.trim() === '' || isOverLimit || disabled || selectedModel === AiModel.PPLX_DECIDER_V1_3}
            className="workspace-send transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
            <ArrowUp size={20} aria-hidden="true" />
          </button>
        </div>
        {(isOverLimit || isApproachingLimit) && (
          <p id={limitMessageId} className="workspace-input-limit" role={isOverLimit ? 'alert' : undefined}>
            {isOverLimit
              ? `Remove ${input.length - MAX_INPUT_LENGTH} character${input.length - MAX_INPUT_LENGTH === 1 ? '' : 's'} to send.`
              : `${input.length} / ${MAX_INPUT_LENGTH} characters`}
          </p>
        )}
      </div>
      {usesOpenRouter && <p className="workspace-provider-note">
        Your question and relevant document excerpts are sent to OpenRouter. Web search is unavailable.
      </p>}
      <p className="workspace-composer-note">
        Check important details against your sources.
        <span>Enter to send</span>
      </p>
    </div>
  );
};

export default ChatInputArea;
