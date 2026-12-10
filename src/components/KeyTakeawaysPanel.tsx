import React, { useState } from 'react';
import CloseIcon from './icons/CloseIcon';
import CopyIcon from './icons/CopyIcon';
import SparklesIcon from './icons/SparklesIcon';
import CheckCircleIcon from './icons/CheckCircleIcon';
import WorkspaceDialog from './WorkspaceDialog';

interface KeyTakeawaysPanelProps {
  takeaways: string[];
  documentTitle: string;
  onClose: () => void;
  onRegenerate?: (count: number) => void;
  isLoading?: boolean;
}

export default function KeyTakeawaysPanel({
  takeaways,
  documentTitle,
  onClose,
  onRegenerate,
  isLoading = false,
}: KeyTakeawaysPanelProps) {
  const [copied, setCopied] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const handleCopyAll = async () => {
    try {
      const text = takeaways.map((item, index) => `${index + 1}. ${item}`).join('\n\n');
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      console.error('Failed to copy:', error);
    }
  };

  const handleCopyOne = async (takeaway: string, index: number) => {
    try {
      await navigator.clipboard.writeText(takeaway);
      setCopiedIndex(index);
      setTimeout(() => setCopiedIndex(null), 2000);
    } catch (error) {
      console.error('Failed to copy:', error);
    }
  };
  const occurrences = new Map<string, number>();

  return (
    <WorkspaceDialog label="Key takeaways" onClose={onClose}>
      <div className="workspace-dialog-panel bg-surface  rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="workspace-tool-heading p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-surface rounded-xl">
                <CheckCircleIcon className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-xl font-semibold">Key Takeaways</h2>
                <p className="text-sm text-secondary truncate max-w-md">
                  {documentTitle}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-hover rounded-full transition-colors"
              aria-label="Close key takeaways"
            >
              <CloseIcon className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center h-full">
              <div className="w-12 h-12 border-4 border-success border-t-transparent rounded-full animate-spin mb-4" />
              <p className="text-secondary ">Extracting key takeaways...</p>
            </div>
          ) : (
            <div className="space-y-4">
              {takeaways.map((takeaway, index) => {
                const occurrence = occurrences.get(takeaway) ?? 0;
                occurrences.set(takeaway, occurrence + 1);
                return (
                <div
                  key={JSON.stringify([takeaway, occurrence])}
                  className="workspace-takeaway group relative border rounded-lg p-4"
                >
                  <div className="flex gap-4">
                    <div className="flex-shrink-0">
                      <div className="w-8 h-8 rounded-full flex items-center justify-center font-semibold" style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text-primary)' }}>
                        {index + 1}
                      </div>
                    </div>
                    <div className="flex-1">
                      <p className="text-primary  leading-relaxed">
                        {takeaway}
                      </p>
                    </div>
                    <button
                      onClick={() => handleCopyOne(takeaway, index)}
                      className="flex-shrink-0 p-2 hover:bg-hover  rounded-lg"
                      aria-label={`Copy takeaway ${index + 1}`}
                    >
                      {copiedIndex === index ? (
                        <CheckCircleIcon className="w-4 h-4 text-success" />
                      ) : (
                        <CopyIcon className="w-4 h-4 text-secondary" />
                      )}
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-default  p-6">
          <div className="flex items-center justify-between">
            <div className="text-sm text-secondary ">
              {takeaways.length} key point{takeaways.length !== 1 ? 's' : ''}
            </div>
            <div className="flex gap-3">
              {onRegenerate && (
                <button
                  onClick={() => onRegenerate(takeaways.length)}
                  disabled={isLoading}
                  className="px-4 py-2 bg-sidebar  text-primary  rounded-lg font-medium hover:bg-hover  transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  <SparklesIcon className="w-4 h-4" />
                  Regenerate
                </button>
              )}
              <button
                onClick={handleCopyAll}
                disabled={isLoading}
                className={`px-4 py-2 rounded-lg font-medium transition-[background-color,color,box-shadow] flex items-center gap-2 ${
                  copied
                    ? 'bg-success-action text-on-action'
                    : 'bg-action   text-on-action hover:shadow-lg'
                } disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                <CopyIcon className="w-4 h-4" />
                {copied ? 'Copied!' : 'Copy All'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </WorkspaceDialog>
  );
}
