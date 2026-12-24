import { X } from 'lucide-react';
import WorkspaceDialog from './WorkspaceDialog';

const shortcuts = [
  { keys: ['Ctrl/⌘', 'K'], description: 'Open search and commands' },
  { keys: ['?'], description: 'Show keyboard shortcuts' },
  { keys: ['B'], description: 'Bookmark the current page while the document is focused' },
  { keys: ['R', 'Shift+R'], description: 'Rotate the focused PDF clockwise or counterclockwise' },
  { keys: ['←', '→'], description: 'Previous or next page in the focused PDF' },
  { keys: ['+', '−', '0'], description: 'Zoom in, zoom out or fit the focused PDF to width' },
  { keys: ['↑', '↓', 'Enter'], description: 'Select and open a search result' },
  { keys: ['←', '→'], description: 'Previous flashcard or next after revealing the answer' },
  { keys: ['↑'], description: 'Flip the current flashcard' },
  { keys: ['0', '–', '5'], description: 'Rate a revealed card' },
  { keys: ['Esc'], description: 'Close dialogs, menus and search' },
];

export default function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  return (
    <WorkspaceDialog label="Keyboard shortcuts" onClose={onClose} dismissOnBackdrop>
      <div className="workspace-dialog-panel shortcut-help">
        <header>
          <h2>Keyboard shortcuts</h2>
          <button type="button" aria-label="Close keyboard shortcuts" onClick={onClose}>
            <X size={19} aria-hidden="true" />
          </button>
        </header>
        <p>Shortcuts work when focus is not in a text field. Search and shortcuts also have buttons on Home and in the study header.</p>
        <dl className="shortcut-list">
          {shortcuts.map(shortcut => (
            <div key={shortcut.description}>
              <dt>
                {shortcut.keys.map(key => <kbd key={key}>{key}</kbd>)}
              </dt>
              <dd>{shortcut.description}</dd>
            </div>
          ))}
        </dl>
      </div>
    </WorkspaceDialog>
  );
}
