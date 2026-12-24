import { FC, useContext, useId, useState } from 'react';
import { ArrowUp, FileText, SlidersHorizontal, Sparkles } from 'lucide-react';
import { ChatModelsContext } from '../hooks/useChatModels';
import type { AiModel, StudyFile } from '../types';
import {
  MAX_CUSTOM_INSTRUCTIONS, customInstructionsLength, hasCustomChatStyle, validInstructions,
  type AnswerLength, type ChatStyleSettings, type StudyMode,
} from '../lib/chatStyle';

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
  styleSettings: ChatStyleSettings;
  onStyleChange: (style: ChatStyleSettings) => void;
  styleStorageUnavailable?: boolean;
}

const ChatInputArea: FC<ChatInputAreaProps> = ({
  input, onInputChange, onSend, onKeyDown, isLoading, disabled, placeholder,
  selectedModel, onModelChange, levelUpEnabled, onToggleLevelUp, selectedFiles,
  textareaRef, styleSettings, onStyleChange, styleStorageUnavailable = false,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsId = useId();
  const helperId = useId();
  const countId = useId();
  const styleActive = hasCustomChatStyle(styleSettings);
  const updateStyle = (patch: Partial<ChatStyleSettings>) => onStyleChange({ ...styleSettings, ...patch });
  const storageWarningId = useId();
  const models = useContext(ChatModelsContext);
  const active = models.find(model => model.id === selectedModel);
  const isOverLimit = input.length > MAX_INPUT_LENGTH;
  const isApproachingLimit = !isOverLimit && input.length >= MAX_INPUT_LENGTH * 0.9;
  const limitMessageId = 'study-question-limit';

  return (
    <div className="workspace-composer">
      <div className="workspace-composer-card">
        <div className="workspace-composer-heading">
          <label htmlFor="study-question" className="sr-only">Your question</label>
          {selectedFiles.length > 0 && (
            <span className="workspace-active-sources" title={`Selected: ${selectedFiles.map(file => file.name).join(', ')}`}>
              <FileText size={13} aria-hidden="true" />
              <span className="truncate">{selectedFiles.length === 1 ? selectedFiles[0].name : `${selectedFiles.length} sources selected`}</span>
            </span>
          )}
        </div>
        <textarea id="study-question" ref={textareaRef} value={input}
          onChange={event => onInputChange(event.target.value)} onKeyDown={onKeyDown}
          placeholder={placeholder} aria-label="Your question" rows={1} disabled={disabled || isLoading}
          aria-invalid={isOverLimit} aria-describedby={isOverLimit || isApproachingLimit ? limitMessageId : undefined} />
        <div className="workspace-composer-controls">
          <select aria-label="Model" value={selectedModel}
            onChange={event => onModelChange(event.target.value)}
            className="workspace-model-select transition-colors" disabled={isLoading}>
            {models.map(model => (
              <option key={model.id} value={model.id}>{model.name}</option>
            ))}
          </select>
          <div className="workspace-composer-options">
            <button type="button" aria-label="Study settings" aria-expanded={settingsOpen}
              aria-controls={settingsId} data-active={styleActive}
              title={styleActive ? 'Study settings (customized)' : 'Study settings'}
              onClick={() => setSettingsOpen(open => !open)}
              className="workspace-composer-option transition-colors">
              <SlidersHorizontal size={14} aria-hidden="true" /><span>Study settings</span>
            </button>
            <button role="switch" aria-label="Level Up+" aria-checked={levelUpEnabled}
              onClick={() => onToggleLevelUp(!levelUpEnabled)} disabled={isLoading}
              className="workspace-composer-option transition-colors">
              <Sparkles size={14} aria-hidden="true" /><span>Level Up+</span>
            </button>
          </div>
          <button onClick={onSend} aria-label="Send message"
            disabled={isLoading || input.trim() === '' || isOverLimit || disabled}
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
      {settingsOpen && (
        <section id={settingsId} className="workspace-style-panel" aria-label="Study settings">
          <div className="workspace-style-grid">
            <label className="workspace-style-field">
              <span>Study mode</span>
              <select aria-label="Study mode" value={styleSettings.studyMode} disabled={isLoading}
                onChange={event => updateStyle({ studyMode: event.target.value as StudyMode })}>
                <option value="default">Default</option>
                <option value="learning_guide">Learning guide</option>
                <option value="socratic">Socratic</option>
              </select>
            </label>
            <label className="workspace-style-field">
              <span>Answer length</span>
              <select aria-label="Answer length" value={styleSettings.answerLength} disabled={isLoading}
                onChange={event => updateStyle({ answerLength: event.target.value as AnswerLength })}>
                <option value="concise">Concise</option>
                <option value="standard">Standard</option>
                <option value="detailed">Detailed</option>
              </select>
            </label>
          </div>
          <label className="workspace-style-field">
            <span>Custom instructions (optional)</span>
            <textarea aria-label="Custom instructions" rows={2} value={styleSettings.customInstructions}
              disabled={isLoading} aria-describedby={`${helperId} ${countId}${styleStorageUnavailable ? ` ${storageWarningId}` : ''}`}
              onChange={event => {
                const value = event.target.value;
                if (validInstructions(value)) updateStyle({ customInstructions: value });
              }} />
          </label>
          <div className="workspace-style-note">
            <span id={helperId}>Style preferences only. Selected sources, citations and abstentions stay unchanged.
              Instructions are sent to the model with each question.</span>
            <span id={countId} aria-live="polite">{customInstructionsLength(styleSettings.customInstructions)} / {MAX_CUSTOM_INSTRUCTIONS}</span>
          </div>
          {styleStorageUnavailable && (
            <p id={storageWarningId} role="status" className="workspace-input-limit">
              Couldn’t save settings in this browser. Changes apply only to this conversation.
            </p>
          )}
        </section>
      )}
      {active && <p className="workspace-provider-note" aria-live="polite">
        <span>{active.description}</span>
        {import.meta.env.VITE_RAG_V2_PLANNING_ENABLED === 'true' &&
          <span> OpenRouter may use up to 3 recent questions from this chat for follow-ups.</span>}
      </p>}
    </div>
  );
};

export default ChatInputArea;
