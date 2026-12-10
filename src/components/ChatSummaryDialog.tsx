import type { StudyFile } from '../types';
import CloseIcon from './icons/CloseIcon';
import SummarizeIcon from './icons/SummarizeIcon';
import DocumentIcon from './icons/DocumentIcon';
import FileIcon from './FileIcon';
import WorkspaceDialog from './WorkspaceDialog';

interface ChatSummaryDialogProps {
  files: StudyFile[];
  hasMessages: boolean;
  view: 'options' | 'selectFile';
  onViewChange: (view: 'options' | 'selectFile') => void;
  onClose: () => void;
  onRequestSummary: (type: 'chat' | 'document', file?: StudyFile) => void;
}

export default function ChatSummaryDialog({ files, hasMessages, view, onViewChange, onClose, onRequestSummary }: ChatSummaryDialogProps) {
  return (
    <WorkspaceDialog label={view === 'options' ? 'Generate Summary' : 'Select a Document'} onClose={onClose}
      className="animate-fade-in" dismissOnBackdrop>
      <div className="relative glass-card max-w-md w-full p-8 animate-fade-in-up">
        <button onClick={onClose} className="absolute top-5 right-5 button-icon" aria-label="Close summary options">
          <CloseIcon className="h-5 w-5" />
        </button>
        {view === 'options' ? (
          <div>
            <h3 className="text-xl font-semibold text-primary mb-3" style={{ letterSpacing: '-0.01em' }}>Generate Summary</h3>
            <p className="text-sm text-secondary mb-6 leading-relaxed">What would you like to summarize?</p>
            <div className="space-y-3">
              <button onClick={() => onRequestSummary('chat')} disabled={!hasMessages}
                className="w-full text-left flex items-center p-5 rounded-2xl transition-colors hover:bg-hover disabled:opacity-40 disabled:cursor-not-allowed border border-default bg-surface">
                <div className="p-3 rounded-xl mr-4 bg-selected"><SummarizeIcon className="h-5 w-5 text-accent" /></div>
                <div>
                  <p className="font-medium text-primary mb-0.5">Chat History</p>
                  <p className="text-xs text-secondary leading-relaxed">Summarize the current conversation</p>
                </div>
              </button>
              <button onClick={() => onViewChange('selectFile')} disabled={files.length === 0}
                className="w-full text-left flex items-center p-5 rounded-2xl transition-colors hover:bg-hover disabled:opacity-40 disabled:cursor-not-allowed border border-default bg-surface">
                <div className="p-3 rounded-xl mr-4 bg-selected"><DocumentIcon className="h-5 w-5 text-accent" /></div>
                <div>
                  <p className="font-medium text-primary mb-0.5">A Document</p>
                  <p className="text-xs text-secondary leading-relaxed">Select one of your uploaded files</p>
                </div>
              </button>
            </div>
          </div>
        ) : (
          <div>
            <button onClick={() => onViewChange('options')} className="button-ghost text-sm mb-5">← Back to options</button>
            <h3 className="text-xl font-semibold text-primary mb-5" style={{ letterSpacing: '-0.01em' }}>Select a Document</h3>
            <div className="max-h-64 overflow-y-auto space-y-2">
              {files.map(file => (
                <button key={file.id} aria-label={file.name} onClick={() => onRequestSummary('document', file)}
                  className="w-full text-left flex items-center p-4 rounded-xl transition-colors hover:bg-hover border border-default bg-surface">
                  <FileIcon type={file.type} className="h-5 w-5 mr-3 flex-shrink-0" />
                  <span className="font-medium text-sm text-primary truncate">{file.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </WorkspaceDialog>
  );
}
