import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import CodeCanvas from '../CodeCanvas';
import CloseIcon from '../icons/CloseIcon';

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
