/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const css = readFileSync(resolve(root, 'src/styles/theme.css'), 'utf8');
const palettes = [...css.matchAll(/(:root|html\.dark)\s*\{([^}]+)\}/g)].slice(0, 2).map(([, , body]) =>
  Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value.trim()])),
);
const value = (palette: Record<string, string>, name: string): string => {
  const token = palette[`--color-${name}`];
  return token.startsWith('var(') ? value(palette, token.slice(12, -1)) : token;
};
const luminance = (hex: string) => {
  const [r, g, b] = hex.slice(1).match(/../g)!.map(part => {
    const c = parseInt(part, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

describe('Glacier Day and Glacier Night', () => {
  it('pins the requested palette without changing decorative borders for control contrast', () => {
    expect(palettes[0]).toMatchObject({
      '--color-bg-primary': '#F7FAFE', '--color-bg-secondary': '#EFF3F9',
      '--color-bg-tertiary': '#FFFFFF', '--color-text-primary': '#182438',
      '--color-text-secondary': '#52647C', '--color-action': '#3159B9',
      '--color-accent-primary-soft': '#E7EFFF', '--color-border-light': '#DCE4EF',
    });
    expect(palettes[1]).toMatchObject({
      '--color-bg-primary': '#0D1119', '--color-bg-secondary': '#121824',
      '--color-bg-tertiary': '#171F2D', '--color-bg-elevated': '#1E293A',
      '--color-text-primary': '#E8EFFA', '--color-text-secondary': '#A7B5C9',
      '--color-action': '#8CAEFF', '--color-accent-primary-soft': '#20314D',
      '--color-border-light': '#2A374B',
    });
  });

  it.each([0, 1])('keeps theme %i text, syntax, status and meaningful boundaries AA', index => {
    const palette = { ...palettes[0], ...palettes[index] };
    const backgrounds = ['bg-primary', 'bg-secondary', 'bg-tertiary', 'bg-elevated', 'accent-primary-soft'];
    for (const bg of backgrounds) {
      for (const fg of ['text-primary', 'text-secondary', 'accent-primary', 'code-keyword', 'code-string', 'code-number', 'code-function', 'code-comment']) {
        expect(contrast(value(palette, fg), value(palette, bg)), `${fg} / ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const fg of ['focus', 'border-medium']) {
        expect(contrast(value(palette, fg), value(palette, bg)), `${fg} / ${bg}`).toBeGreaterThanOrEqual(3);
      }
    }
    for (const bg of ['action', 'action-hover']) {
      expect(contrast(value(palette, 'on-action'), value(palette, bg))).toBeGreaterThanOrEqual(4.5);
    }
    for (const status of ['success', 'warning', 'error', 'info']) {
      expect(contrast(value(palette, status), value(palette, `${status}-soft`)), status).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('uses semantic colors at the consumer instead of legacy utility override farms', () => {
    for (const file of readdirSync(resolve(root, 'src/components')).filter(name => name.endsWith('.tsx'))) {
      const source = readFileSync(resolve(root, 'src/components', file), 'utf8');
      expect(source, file).not.toMatch(/(?:bg|text|border|ring)-(?:gray|slate|blue|purple|red|green|white|black)(?:-\d|\/|["\s])/);
    }
    const workspace = readFileSync(resolve(root, 'src/styles/workspace.css'), 'utf8');
    expect(workspace).not.toContain('Legacy utility colors');
    expect(workspace).not.toMatch(/html\.dark/);
  });

  it('keeps glass text AA even over black or white content', () => {
    for (const index of [0, 1]) {
      const palette = { ...palettes[0], ...palettes[index] };
      const [r, g, b, percent] = palette['--color-glass-tint'].match(/[\d.]+/g)!.map(Number);
      for (const underlay of [0, 255]) {
        const background = '#' + [r, g, b].map(channel =>
          Math.round(channel * percent / 100 + underlay * (1 - percent / 100)).toString(16).padStart(2, '0'),
        ).join('');
        for (const foreground of ['text-primary', 'text-secondary', 'accent-primary']) {
          expect(contrast(value(palette, foreground), background)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('keeps math geometry identical and code colors semantic', () => {
    const global = readFileSync(resolve(root, 'src/styles/global.css'), 'utf8');
    expect(global).not.toMatch(/html\.dark\s+\.katex/);
    const code = readFileSync(resolve(root, 'src/components/CodeCanvas.tsx'), 'utf8');
    expect(code).not.toMatch(/vscDarkPlus|oneLight|theme ===/);
    expect(code).toContain('--color-code-keyword');
    expect(css).toContain('prefers-reduced-transparency: reduce');
    expect(css).toContain('@supports ((backdrop-filter:');
  });
});
