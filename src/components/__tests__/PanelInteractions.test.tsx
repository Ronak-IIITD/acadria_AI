import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import SplitView from '../SplitView';
import HighlightsPanel from '../HighlightsPanel';
import Header from '../Header';
import { useScrollReveal } from '../../hooks/useScrollReveal';

const highlightState = vi.hoisted(() => ({
  summary: { total: 1, byColor: { yellow: [{ _id: 'a', content: 'First highlight', color: 'yellow' }] } },
}));
vi.mock('../../hooks/useHighlights', () => ({
  useHighlights: () => ({ summary: highlightState.summary, deleteHighlight: vi.fn() }),
}));
afterEach(() => vi.restoreAllMocks());

it('lets keyboard users resize the document pane within its bounds', () => {
  render(<SplitView leftPanel={<p>Document</p>} rightPanel={<p>Chat</p>} />);
  const separator = screen.getByRole('separator', { name: 'Resize document pane' });
  expect(separator).toHaveAttribute('aria-valuenow', '50');
  fireEvent.keyDown(separator, { key: 'ArrowRight' });
  expect(separator).toHaveAttribute('aria-valuenow', '55');
  fireEvent.keyDown(separator, { key: 'Home' });
  expect(separator).toHaveAttribute('aria-valuenow', '30');
  fireEvent.keyDown(separator, { key: 'ArrowLeft' });
  expect(separator).toHaveAttribute('aria-valuenow', '30');
  fireEvent.keyDown(separator, { key: 'End' });
  expect(separator).toHaveAttribute('aria-valuenow', '70');
});

it('releases drag styles on unmount', () => {
  const { unmount } = render(<SplitView leftPanel={null} rightPanel={null} />);
  fireEvent.mouseDown(screen.getByRole('separator', { name: 'Resize document pane' }));
  expect(document.body.style.cursor).toBe('col-resize');
  unmount();
  expect(document.body.style.cursor).toBe('');
  expect(document.body.style.userSelect).toBe('');
});

it('keeps a highlight group collapsed when the subscription refreshes', () => {
  const props = { documentId: 'source', documentTitle: 'Notes', onClose: vi.fn(), onAskAboutHighlight: vi.fn() };
  const { rerender } = render(<HighlightsPanel {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Yellow (1)' }));
  expect(screen.queryByText('First highlight')).not.toBeInTheDocument();
  highlightState.summary = { total: 2, byColor: { yellow: [
    { _id: 'a', content: 'First highlight', color: 'yellow' },
    { _id: 'b', content: 'Second highlight', color: 'yellow' },
  ] } };
  rerender(<HighlightsPanel {...props} />);
  expect(screen.queryByText('First highlight')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Yellow (2)' }));
  expect(screen.getByText('Second highlight')).toBeInTheDocument();
});

it('disconnects header and scroll reveal observers on unmount', () => {
  const disconnect = vi.fn();
  vi.stubGlobal('IntersectionObserver', class {
    observe = vi.fn();
    disconnect = disconnect;
  });
  function Reveal() {
    const { ref } = useScrollReveal();
    return <section ref={ref}>Reveal</section>;
  }
  const { unmount } = render(<><Header user={null} onLogout={vi.fn()} onLoginClick={vi.fn()} isScrolled={false} /><Reveal /></>);
  act(() => unmount());
  expect(disconnect).toHaveBeenCalledTimes(2);
  vi.unstubAllGlobals();
});
