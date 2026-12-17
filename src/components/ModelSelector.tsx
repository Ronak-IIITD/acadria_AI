import { FC, useContext } from 'react';
import { ChatModelsContext } from '../hooks/useChatModels';
import { AiModel } from '../types';

interface ModelSelectorProps {
  selectedModel: AiModel;
  onModelChange: (model: AiModel) => void;
}

const ModelSelector: FC<ModelSelectorProps> = ({ selectedModel, onModelChange }) => {
  const models = useContext(ChatModelsContext);
  return (
    <div>
      <label 
        htmlFor="model-select" 
        className="block text-sm font-semibold mb-2"
        style={{ color: 'var(--color-text-primary)' }}
      >
        AI Model
      </label>
      <select
        id="model-select"
        value={selectedModel}
        onChange={(e) => onModelChange(e.target.value as AiModel)}
        className="w-full rounded-lg p-2.5 focus:ring-2 focus:ring-accent focus:border-accent transition-colors text-sm"
        style={{
          background: 'var(--color-bg-elevated)',
          border: '1px solid var(--color-border-soft)',
          color: 'var(--color-text-primary)'
        }}
      >
        {models.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}
      </select>
    </div>
  );
};

export default ModelSelector;
