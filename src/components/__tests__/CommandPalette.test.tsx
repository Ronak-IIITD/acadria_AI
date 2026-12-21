import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CommandPalette from '../CommandPalette';
import ShortcutsHelp from '../ShortcutsHelp';
import { request, type Item } from '../../services/library';
import type { StudyFile } from '../../types';

vi.mock('../../services/library', async importOriginal => ({
  ...(await importOriginal<typeof import('../../services/library')>()),
  request: vi.fn(),
}));

const source: StudyFile = { id: 'f1', name: 'Biology notes.pdf', type: 'PDF', size: 10, content: '' };
const note: Item = {
  id: 'n1', kind: 'note', title: 'Mitosis summary', body: 'Phases of mitosis and the spindle.',
  sources: [], revision: 1, created_at: '2026-12-20T10:00:00Z', updated_at: '2026-12-20T10:00:00Z', shared: false,
};

afterEach(() => {
  vi.mocked(request).mockReset();
  vi.mocked(localStorage.getItem).mockReset();
});

const renderPalette = (props: Partial<Parameters<typeof CommandPalette>[0]> = {}) => {
  const callbacks = {
    onClose: vi.fn(), onOpenFile: vi.fn(), onOpenSpace: vi.fn(), onOpenStudio: vi.fn(),
    onOpenProgress: vi.fn(), onHome: vi.fn(), onShortcuts: vi.fn(),
  };
  const view = render(<CommandPalette files={[source]} ownerId="alice" {...callbacks} {...props} />);
  return { ...view, ...callbacks };
};

it('searches owner-scoped spaces, sources, saved work and commands and opens the chosen result', async () => {
  const spaces = new Map([
    ['studySpaces:alice', JSON.stringify([{ id: 'cell', name: 'Cell biology', ids: ['f1'], goal: 'Mitosis' }])],
    ['studySpaces:bob', JSON.stringify([{ id: 'foreign', name: 'Foreign secret', ids: [] }])],
  ]);
  vi.mocked(localStorage.getItem).mockImplementation(key => spaces.get(key) ?? null);
  vi.mocked(request).mockResolvedValue({ items: [note] });
  const view = renderPalette();

  const input = screen.getByRole('combobox', { name: /Search sources, spaces, saved work and commands/i });
  expect(input).toHaveFocus();
  expect(input).toHaveAttribute('aria-expanded', 'true');
  expect(input).toHaveAttribute('aria-controls');
  expect(await screen.findByRole('option', { name: /Note: Mitosis summary/ })).toBeVisible();
  expect(screen.getByRole('option', { name: /Open source: Biology notes.pdf/ })).toBeVisible();
  expect(screen.getByRole('option', { name: /Open space: Cell biology/ })).toBeVisible();
  expect(screen.queryByText(/Foreign secret/)).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(/results?/i);

  fireEvent.change(input, { target: { value: 'mitosis' } });
  expect(screen.getByRole('option', { name: /Note: Mitosis summary/ })).toBeVisible();
  expect(screen.getByRole('option', { name: /Open space: Cell biology/ })).toBeVisible();
  expect(screen.queryByRole('option', { name: /Biology notes\.pdf/ })).not.toBeInTheDocument();

  fireEvent.change(input, { target: { value: 'phases' } });
  const option = screen.getByRole('option', { name: /Note: Mitosis summary/ });
  expect(input).toHaveAttribute('aria-activedescendant', option.id);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(view.onOpenStudio).toHaveBeenCalledWith(note);
  expect(view.onClose).toHaveBeenCalledOnce();

  fireEvent.change(input, { target: { value: 'Foreign' } });
  expect(screen.getByText(/No matching/)).toBeVisible();
});

it('moves through matches with arrow keys and keeps sources usable when saved work fails to load', async () => {
  vi.mocked(localStorage.getItem).mockReturnValue(null);
  vi.mocked(request).mockRejectedValue(new Error('Library offline'));
  const view = renderPalette();
  expect(await screen.findByRole('alert')).toHaveTextContent('Library offline');

  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: 'biology' } });
  const options = screen.getAllByRole('option');
  expect(options).toHaveLength(1);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(options[0]).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(view.onOpenFile).toHaveBeenCalledWith(source);
  expect(view.onOpenSpace).not.toHaveBeenCalled();
});

it('handles wrap-around arrow navigation and the shortcuts command', async () => {
  vi.mocked(localStorage.getItem).mockReturnValue(null);
  vi.mocked(request).mockResolvedValue({ items: [] });
  const view = renderPalette({ files: [] });
  const input = screen.getByRole('combobox');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/results?/i));
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  const options = screen.getAllByRole('option');
  expect(options[options.length - 1]).toHaveAttribute('aria-selected', 'true');
  fireEvent.change(input, { target: { value: 'keyboard shortcuts' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(view.onShortcuts).toHaveBeenCalledOnce();
  expect(view.onClose).toHaveBeenCalledOnce();
});

it('returns focus to the trigger after Escape closes the palette', async () => {
  vi.mocked(localStorage.getItem).mockReturnValue(null);
  vi.mocked(request).mockResolvedValue({ items: [] });
  function Harness() {
    const [open, setOpen] = useState(false);
    return <>
      <button type="button" onClick={() => setOpen(true)}>Open search</button>
      {open && <CommandPalette files={[source]} ownerId="alice" onClose={() => setOpen(false)}
        onOpenFile={vi.fn()} onOpenSpace={vi.fn()} onOpenStudio={vi.fn()} onOpenProgress={vi.fn()}
        onHome={vi.fn()} onShortcuts={vi.fn()} />}
    </>;
  }
  render(<Harness />);
  const trigger = screen.getByRole('button', { name: 'Open search' });
  trigger.focus();
  fireEvent.click(trigger);
  const input = await screen.findByRole('combobox');
  await act(async () => { await Promise.resolve(); });
  expect(input).toHaveFocus();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it('lists the implemented keyboard shortcuts and closes with focus restored', () => {
  vi.mocked(localStorage.getItem).mockReturnValue(null);
  vi.mocked(request).mockResolvedValue({ items: [] });
  const close = vi.fn();
  const trigger = document.createElement('button');
  document.body.append(trigger);
  trigger.focus();
  const { rerender } = render(<ShortcutsHelp onClose={close} />);
  expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Keyboard shortcuts' })).toBeVisible();
  expect(screen.getByText(/Open search and commands/)).toBeVisible();
  expect(screen.getByText(/Bookmark the current page/)).toBeVisible();
  expect(screen.getByText(/Rate a revealed card/)).toBeVisible();
  const closeButton = screen.getByRole('button', { name: 'Close keyboard shortcuts' });
  expect(closeButton).toHaveFocus();
  fireEvent.click(closeButton);
  expect(close).toHaveBeenCalledOnce();
  rerender(<ShortcutsHelp onClose={close} />);
  fireEvent(screen.getByRole('dialog', { name: 'Keyboard shortcuts' }), new Event('cancel', { cancelable: true }));
  expect(close).toHaveBeenCalledTimes(2);
  rerender(<></>);
  expect(trigger).toHaveFocus();
  trigger.remove();
});
