import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import SidebarMenu from '../SidebarMenu';

vi.mock('../SettingsPanel', () => ({ default: () => null }));
vi.mock('../FileUpload', () => ({ default: () => <button>Upload fixture</button> }));

afterEach(() => vi.restoreAllMocks());

const props = () => ({
  isOpen: true, onClose: vi.fn(), files: [], selectedFileIds: new Set<string>(),
  onFilesAdded: vi.fn(), onToggleFile: vi.fn(), onSelectAll: vi.fn(), onFileView: vi.fn(),
  onFileDelete: vi.fn(), onGenerateFlashcards: vi.fn(), onGenerateQuiz: vi.fn(),
  onGenerateSummary: vi.fn(), onGenerateTakeaways: vi.fn(), onStudyFlashcards: vi.fn(),
});

it('contains keyboard focus in the mobile drawer, dismisses with Escape and restores the trigger', async () => {
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
  const trigger = document.createElement('button');
  document.body.append(trigger);
  trigger.focus();
  const callbacks = props();
  const { rerender } = render(<SidebarMenu {...callbacks} />);
  const dialog = await screen.findByRole('dialog', { name: 'Study sources' });
  const close = screen.getByRole('button', { name: 'Close menu' });
  await waitFor(() => expect(close).toHaveFocus());
  fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
  expect(dialog).toContainElement(document.activeElement as HTMLElement);
  expect(close).not.toHaveFocus();
  fireEvent.keyDown(document, { key: 'Tab' });
  expect(close).toHaveFocus();
  trigger.focus();
  expect(close).toHaveFocus();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(callbacks.onClose).toHaveBeenCalledOnce();
  rerender(<SidebarMenu {...callbacks} isOpen={false} />);
  expect(trigger).toHaveFocus();
  trigger.remove();
});

it('releases modal semantics and focus containment when the persistent desktop rail takes over', async () => {
  let onChange: ((event: { matches: boolean }) => void) | undefined;
  const media = {
    matches: false,
    addEventListener: vi.fn((_, listener) => { onChange = listener; }),
    removeEventListener: vi.fn(),
  };
  vi.spyOn(window, 'matchMedia').mockReturnValue(media as unknown as MediaQueryList);
  const callbacks = props();
  const { unmount } = render(<SidebarMenu {...callbacks} />);
  await screen.findByRole('dialog', { name: 'Study sources' });
  media.matches = true;
  // A real MediaQueryList dispatches change when the 1280px boundary is crossed.
  act(() => onChange?.({ matches: true }));
  expect(screen.queryByRole('dialog', { name: 'Study sources' })).not.toBeInTheDocument();
  expect(screen.getByRole('complementary', { name: 'Study sources' })).not.toHaveAttribute('aria-modal', 'true');
  const outside = document.createElement('button');
  document.body.append(outside);
  outside.focus();
  expect(outside).toHaveFocus();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(callbacks.onClose).not.toHaveBeenCalled();
  media.matches = false;
  act(() => onChange?.({ matches: false }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Close menu' })).toHaveFocus());
  expect(screen.getByRole('dialog', { name: 'Study sources' })).toHaveAttribute('aria-modal', 'true');
  unmount();
  expect(media.removeEventListener).toHaveBeenCalled();
  outside.remove();
});

it('uses the latest committed close callback without reopening the drawer', async () => {
  const callbacks = props();
  const { rerender } = render(<SidebarMenu {...callbacks} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Close menu' })).toHaveFocus());
  const onClose = vi.fn();
  rerender(<SidebarMenu {...callbacks} onClose={onClose} />);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledOnce();
  expect(callbacks.onClose).not.toHaveBeenCalled();
});
