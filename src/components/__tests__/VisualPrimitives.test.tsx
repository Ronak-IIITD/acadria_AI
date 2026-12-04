import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CodeCanvas from '../CodeCanvas';
import CloseIcon from '../icons/CloseIcon';
import SpotlightCard from '../SpotlightCard';

afterEach(cleanup);

it('keeps the code text on the shared mono face rather than the syntax theme default', () => {
  const { container } = render(<CodeCanvas code="print('hello')" language="python" />);
  expect(container.querySelector('code')?.style.fontFamily).toBe('var(--font-mono)');
});

it('gives unsized close icons a visible default size without overriding explicit sizing', () => {
  const { container, rerender } = render(<CloseIcon />);
  expect(container.querySelector('svg')).toHaveClass('h-5', 'w-5');
  rerender(<CloseIcon className="h-4 w-4" />);
  expect(container.querySelector('svg')).toHaveClass('h-4', 'w-4');
  expect(container.querySelector('svg')).not.toHaveClass('h-5');
});

it('keeps spotlight content actionable and skips pointer motion when reduced motion is requested', () => {
  const onClick = vi.fn();
  const { container } = render(<SpotlightCard><button onClick={onClick}>Start</button></SpotlightCard>);
  const card = container.firstElementChild as HTMLElement;
  vi.mocked(window.matchMedia).mockReturnValueOnce({ matches: true } as MediaQueryList);
  fireEvent.pointerMove(card, { pointerType: 'mouse', clientX: 20, clientY: 30 });
  expect(card.style.getPropertyValue('--spotlight-x')).toBe('');
  fireEvent.click(container.querySelector('button')!);
  expect(onClick).toHaveBeenCalledOnce();
});
