import type { StudyFile } from '../types';
import FileIcon from './FileIcon';

export default function SourceChoices({ files, onChoose }: {
  files: StudyFile[];
  onChoose: (file: StudyFile) => void;
}) {
  return (
    <div className="max-h-64 overflow-y-auto space-y-2">
      {files.map(file => (
        <button key={file.id} aria-label={file.name} onClick={() => onChoose(file)}
          className="w-full text-left flex items-center p-4 rounded-xl transition-colors hover:bg-hover border border-default bg-surface">
          <FileIcon type={file.type} className="h-5 w-5 mr-3 flex-shrink-0" />
          <span className="font-medium text-sm text-primary [overflow-wrap:anywhere]">{file.name}</span>
        </button>
      ))}
    </div>
  );
}
