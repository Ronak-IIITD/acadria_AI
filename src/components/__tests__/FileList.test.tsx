import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import FileList from '../FileList';

it('preserves source selection, reading, and every per-document tool behind disclosure', () => {
  const file = { id: 'source', name: 'Lecture notes.pdf', type: 'PDF' as const, size: 2048, content: '' };
  const callbacks = {
    onToggleFile: vi.fn(), onSelectAll: vi.fn(), onDelete: vi.fn(), onView: vi.fn(),
    onGenerateFlashcards: vi.fn(), onGenerateQuiz: vi.fn(), onGenerateSummary: vi.fn(),
    onGenerateKeyTakeaways: vi.fn(), onStudyFlashcards: vi.fn(),
  };
  render(<FileList files={[file]} selectedFileIds={new Set(['source'])}
    flashcardCounts={{ source: 5 }} {...callbacks} />);
  fireEvent.click(screen.getByRole('button', { name: 'Deselect source' }));
  expect(callbacks.onToggleFile).toHaveBeenCalledWith('source');
  fireEvent.click(screen.getByRole('button', { name: 'All sources selected' }));
  expect(callbacks.onSelectAll).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'View Lecture notes.pdf' }));
  expect(callbacks.onView).toHaveBeenCalledWith(file);
  expect(screen.getByText(/2.0 KB/)).toBeInTheDocument();
  fireEvent.click(screen.getByText(/Study tools/));
  for (const [name, callback] of [
    ['Generate flashcards', callbacks.onGenerateFlashcards], ['Generate quiz', callbacks.onGenerateQuiz],
    ['Generate summary', callbacks.onGenerateSummary], ['Generate key takeaways', callbacks.onGenerateKeyTakeaways],
    ['Study flashcards', callbacks.onStudyFlashcards],
  ] as const) {
    fireEvent.click(screen.getByRole('button', { name: `${name} for ${file.name}` }));
    expect(callback).toHaveBeenCalledWith(file);
  }
  fireEvent.click(screen.getByRole('button', { name: `Delete ${file.name}` }));
  expect(callbacks.onDelete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(callbacks.onDelete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: `Delete ${file.name}` }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  expect(callbacks.onDelete).toHaveBeenCalledWith('source');
});

it('keeps searching and sortable source order', () => {
  const callbacks = { onToggleFile: vi.fn(), onSelectAll: vi.fn(), onDelete: vi.fn(), onView: vi.fn() };
  render(<FileList files={[
    { id: 'a', name: 'A.pdf', type: 'PDF', size: 2000, content: '' },
    { id: 'b', name: 'B.txt', type: 'TXT', size: 20, content: '' },
  ]} selectedFileIds={new Set()} {...callbacks} />);
  fireEvent.click(screen.getByText('Sort by name'));
  fireEvent.click(screen.getByRole('button', { name: 'Sort by size' }));
  expect(screen.getAllByRole('button', { name: /^View/ })[0]).toHaveAccessibleName('View B.txt');
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search documents' }), { target: { value: 'A.pdf' } });
  expect(screen.getAllByRole('button', { name: /^View/ })).toHaveLength(1);
});

it('portals deletion outside its source list, focuses Cancel, and restores focus on Escape cancellation', () => {
  const onDelete = vi.fn();
  const { container } = render(<FileList
    files={[{ id: 'source', name: 'Notes.pdf', type: 'PDF', size: 10, content: '' }]}
    selectedFileIds={new Set(['source'])} onToggleFile={vi.fn()} onSelectAll={vi.fn()} onDelete={onDelete} />);
  fireEvent.click(screen.getByText('Study tools for Notes.pdf'));
  const trigger = screen.getByRole('button', { name: 'Delete Notes.pdf' });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole('dialog', { name: 'Delete source?' });
  expect(container).not.toContainElement(dialog);
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  const confirm = screen.getByRole('button', { name: 'Delete' });
  expect(cancel).toHaveFocus();
  fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true });
  expect(confirm).toHaveFocus();
  fireEvent.keyDown(confirm, { key: 'Tab' });
  expect(cancel).toHaveFocus();
  fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(onDelete).not.toHaveBeenCalled();
  expect(trigger).toHaveFocus();
});
