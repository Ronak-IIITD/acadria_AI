import { FC, useContext } from 'react';
import { ArrowUp, FileText, Sparkles } from 'lucide-react';
import { AiModel } from '../types';
import { ChatModelsContext } from '../hooks/useChatModels';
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
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

const ChatInputArea: FC<ChatInputAreaProps> = ({
  input, onInputChange, onSend, onKeyDown, isLoading, disabled, placeholder,
  selectedModel, onModelChange, levelUpEnabled, onToggleLevelUp, selectedFiles,
  textareaRef,
}) => {
  const models = useContext(ChatModelsContext);
  const active = models.find(model => model.id === selectedModel);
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
              <option key={model.id} value={model.id}>{model.name}</option>
            ))}
          </select>
          <div className="workspace-composer-options">
            <button role="switch" aria-label="Level Up+" aria-checked={levelUpEnabled}
              onClick={() => onToggleLevelUp(!levelUpEnabled)} disabled={isLoading}
              className="workspace-composer-option transition-colors">
              <Sparkles size={14} aria-hidden="true" /><span>Level Up+</span>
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
      {active && <p className="workspace-provider-note" aria-live="polite">{active.description}</p>}
      <p className="workspace-composer-note">
        Check important details against your sources.
        <span>Enter to send</span>
      </p>
    </div>
  );
};

export default ChatInputArea;
