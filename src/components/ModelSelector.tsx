import { FC } from 'react';
import { AiModel } from '../types';

interface ModelSelectorProps {
  selectedModel: AiModel;
  onModelChange: (model: AiModel) => void;
}

const ModelSelector: FC<ModelSelectorProps> = ({ selectedModel, onModelChange }) => {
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
        className="w-full rounded-lg p-2.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all text-sm"
        style={{
          background: 'var(--color-bg-elevated)',
          border: '1px solid var(--color-border-soft)',
          color: 'var(--color-text-primary)'
        }}
      >
        {Object.values(AiModel).map((model) => {
          const modelNames: Record<string, string> = {
            [AiModel.GEMINI_FLASH]: "Gemini Flash",
            [AiModel.GEMINI_PRO]: "Gemini Pro",
            [AiModel.GROK]: "Grok 4",
            [AiModel.GPT4ALL]: "GPT4All (Local)",
            [AiModel.LLAMA2]: "LLaMA 2 (Local)",
            [AiModel.NEMOTRON_3_5_LIGHTNING]: "NVIDIA Nemotron 3.5 Lightning (OpenRouter, Free)",
            [AiModel.GEMMA_4_31B]: "Google Gemma 4 31B (OpenRouter, Free)",
            [AiModel.PPLX_DECIDER_V1_3]: "Perplexity PPLX Decider v1.3 (Decisions only)",
          };
          
          return (
            <option key={model} value={model} disabled={model === AiModel.PPLX_DECIDER_V1_3} className="bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100">
              {modelNames[model] || model}
            </option>
          );
        })}
      </select>
    </div>
  );
};

export default ModelSelector;
