import React from 'react';
import { OpenUIAnswer } from './AiMessageOpenUI';

export interface ContentBlock {
  type: 'text' | 'math' | 'code';
  value: string;
  language?: string;
  filename?: string;
}

interface AiMessageRendererProps {
  blocks: ContentBlock[];
  className?: string;
}

/** Formats existing structured messages locally through a small OpenUI component library. */
export const AiMessageRenderer: React.FC<AiMessageRendererProps> = ({ blocks, className = '' }) => {
  if (!blocks || blocks.length === 0) {
    console.warn('⚠️  AiMessageRenderer: No blocks to display');
    return (
      <p className="text-gray-400 dark:text-gray-500 italic">
        No content to display
      </p>
    );
  }

  return (
    <div className={`ai-message-blocks min-w-0 space-y-3 ${className}`}>
      <OpenUIAnswer blocks={blocks} />
    </div>
  );
};

/**
 * Debug version of AiMessageRenderer
 * Shows raw block data for troubleshooting
 */
export const AiMessageRendererDebug: React.FC<AiMessageRendererProps & { rawResponse?: string }> = ({
  blocks,
  rawResponse,
  className = ''
}) => {
  const [showDebug, setShowDebug] = React.useState(false);

  return (
    <div className={className}>
      <button
        onClick={() => setShowDebug(!showDebug)}
        className="mb-2 px-2 py-1 text-xs bg-gray-200 dark:bg-gray-700 rounded hover:bg-gray-300 dark:hover:bg-gray-600"
      >
        {showDebug ? '🔍 Hide Debug' : '🔍 Show Debug'}
      </button>

      {showDebug && (
        <div className="mb-4 p-4 bg-gray-100 dark:bg-gray-800 rounded-lg text-xs space-y-3 overflow-auto max-h-96">
          {rawResponse && (
            <div>
              <h4 className="font-bold mb-1">Raw AI Output:</h4>
              <pre className="whitespace-pre-wrap break-words">{rawResponse}</pre>
            </div>
          )}
          <div>
            <h4 className="font-bold mb-1">Parsed Blocks ({blocks.length}):</h4>
            <pre className="whitespace-pre-wrap break-words">{JSON.stringify(blocks, null, 2)}</pre>
          </div>
        </div>
      )}

      <AiMessageRenderer blocks={blocks} />
    </div>
  );
};

export default AiMessageRenderer;
