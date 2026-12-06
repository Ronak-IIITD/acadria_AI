import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import BrandLogo from '../BrandLogo';
import AIBookIcon from '../icons/AIBookIcon';

afterEach(cleanup);

it('uses the supplied outlined wordmark with one text alternative', () => {
  const { container } = render(<a href="#home"><BrandLogo /></a>);
  expect(screen.getByRole('link', { name: 'Acadira AI' })).toBeInTheDocument();
  expect(screen.getByText('Acadira AI')).toHaveClass('sr-only');
  expect(container.querySelector('.brand-logo-wordmark')).toHaveAttribute('src', '/brand/acadira-glass-logo.svg');
  expect(container.querySelector('.brand-logo-symbol')).toHaveAttribute('src', '/brand/acadira-glass-icon.svg');
  expect(container.querySelector('.brand-logo-wordmark-night')).toHaveAttribute('src', '/brand/acadira-glass-logo-night.svg');
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
});

it('changes only the lettering fill in the Night legibility derivative', () => {
  const original = readFileSync('public/brand/acadira-glass-logo.svg', 'utf8');
  const night = readFileSync('public/brand/acadira-glass-logo-night.svg', 'utf8');
  expect(original).toContain('<g fill="#4368AA" aria-label="Acadira AI">');
  expect(night).toBe(original.replace('<g fill="#4368AA"', '<g fill="#8CAEFF"'));
});

it('keeps the shared symbol styling and explicit accessible title API', () => {
  render(<AIBookIcon className="h-9 w-9" title="Acadira" style={{ width: 36 }} />);
  const symbol = screen.getByRole('img', { name: 'Acadira' });
  expect(symbol).toHaveAttribute('src', '/brand/acadira-glass-icon.svg');
  expect(symbol).toHaveClass('h-9', 'w-9');
  expect(symbol).toHaveStyle({ width: '36px' });
});
