import { expect, it } from 'vitest';
import { equivalent, polynomial } from '../polynomial';

it.each([
  ['0.1x + .2', '(x+2)/10'],
  ['x(x+2)/10', '.10*x^2+.20x'],
  ['(x-1)(x+1)', 'x^2-1'],
  ['(2x+3)^2', '4x^2+12x+9'],
  ['−x^2 + 2(x - 1)', '-1*x*x+2*x-2'],
  ['x/3+x/3+x/3', 'x'],
  ['(x+x)^4', '16*x^4'],
  ['0.1+0.2-0.3', '0x'],
  ['0.000001x', 'x/1000000'],
  ['(-999999999.999999)*x^2 + (-2)*x', '-x*(999999999.999999x + 2)'],
])('recognizes exact polynomial equivalence: %s', (a, b) => {
  expect(equivalent(a, b)).toBe(true);
});

it('distinguishes near misses and expressions agreeing only at selected points', () => {
  expect(equivalent('x/3', '.333333x')).toBe(false);
  expect(equivalent('x(x-1)(x+1)', '0')).toBe(false);
  expect(equivalent('-x^2', '(-x)^2')).toBe(false);
  expect(equivalent('x+1', 'x+1.000001')).toBe(false);
});

it('rejects malformed, ambiguous, executable and oversized input without evaluating it', () => {
  for (const value of ['', ' ', 'x=1', 'y', 'xx', 'x2', '1 2', '1..2', '.', '1e4', '1.1234567',
    'x+', '()', 'x)', '(x', '2**3', 'x^0', 'x^-1', 'x^5', 'x^2^2', 'x^4*x', 'x/(x-x)', 'x/x',
    '1/0', '1/2x', 'x/2^2', 'sqrt(x)', 'alert(1)', 'globalThis.x=2', '<svg onload=alert(1)>',
    'x;1', 'x\n+1', 'x'.padEnd(121), '('.repeat(20) + 'x' + ')'.repeat(20),
    '('.repeat(10) + '999999999' + ')^4'.repeat(10)]) {
    expect(polynomial(value), value).toBeUndefined();
    expect(equivalent(value, value)).toBe(false);
  }
});
