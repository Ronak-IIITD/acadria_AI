import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AiMessageRenderer, { AiMessageRendererDebug, type ContentBlock } from '../AiMessageRenderer';
import { answerLibrary } from '../../lib/answerLibrary';
import { buildAnswerProgram } from '../../lib/buildAnswerProgram';
import { createParser, parseMessage, type ElementNode } from '@openuidev/react-lang';

afterEach(cleanup);

it('opts out of the pinned SDK development bootstrap before it can fetch devtools', async () => {
  const flags = globalThis as typeof globalThis & { [key: symbol]: boolean | undefined };
  const key = Symbol.for('openui.devtools.autoMount');
  const previous = flags[key];
  delete flags[key];
  vi.resetModules();
  try {
    await import('../openuiDevtoolsGuard');
    expect(flags[key]).toBe(true);
  } finally {
    if (previous === undefined) delete flags[key];
    else flags[key] = previous;
  }
});

it('shows tag markup as literal text while retaining supported bold and line breaks', () => {
  const { container } = render(
    <AiMessageRenderer blocks={[{ type: 'text', value: '<em>literal</em>\n**Supported bold**' }]} />
  );

  expect(screen.getByText(/<em>literal<\/em>/)).toBeVisible();
  expect(container.querySelector('em')).toBeNull();
  expect(container.querySelector('strong')).toHaveTextContent('Supported bold');
  expect(container.querySelectorAll('br')).toHaveLength(1);
});

it('uses MathML with TeX annotations and hides duplicate visual markup from assistive technology', () => {
  const { container } = render(<AiMessageRenderer blocks={[
    { type: 'text', value: 'Inline $x^2 + y^2$.\n\n$$\nE = mc^2\n$$' },
    { type: 'math', value: '\\frac{1}{2}mv^2' },
  ]} />);
  const annotations = [...container.querySelectorAll('annotation[encoding="application/x-tex"]')]
    .map(node => node.textContent);
  expect(annotations).toContain('x^2 + y^2');
  expect(annotations).toContain('E = mc^2');
  expect(annotations).toContain('\\frac{1}{2}mv^2');
  expect(container.querySelectorAll('math').length).toBeGreaterThanOrEqual(3);
  expect(container.querySelectorAll('.katex-html').length).toBeGreaterThanOrEqual(3);
  container.querySelectorAll('.katex-html').forEach(node => expect(node).toHaveAttribute('aria-hidden', 'true'));
});

it('formats a mixed answer with heading hierarchy, lists, a contained table, math, and code', () => {
  const { container } = render(
    <AiMessageRenderer className="custom-answer" blocks={[
      { type: 'text', value: '# Working with energy\n\n## Key ideas\n\n- First idea\n- Second idea\n\n1. Measure\n2. Calculate\n\n| Quantity | Value |\n| --- | --- |\n| Mass | 2 kg |\n\nInline $x^2$.\n\n$$\nE = mc^2\n$$\n\n```python\nprint("fenced")\n```' },
      { type: 'math', value: '\\frac{1}{2}mv^2' },
      { type: 'code', value: 'const answer = 42;', language: 'typescript', filename: 'answer.ts' },
      { type: 'text', value: '**Final answer:** 42' },
    ]} />
  );

  expect(screen.getByRole('heading', { level: 1, name: 'Working with energy' })).toBeVisible();
  expect(screen.getByRole('heading', { level: 2, name: 'Key ideas' })).toBeVisible();
  expect(container.querySelectorAll('ul > li')).toHaveLength(2);
  expect(container.querySelectorAll('ol > li')).toHaveLength(2);
  expect(screen.getByRole('table')).toHaveTextContent('Mass');
  expect(screen.getByRole('region', { name: 'Answer table' })).toHaveAttribute('tabindex', '0');
  expect(screen.getByRole('region', { name: 'Answer table' })).toHaveClass('overflow-x-auto');
  expect(container.querySelector('.ai-text .katex-display')).not.toBeNull();
  expect(container.querySelector('.ai-math .katex-display')).not.toBeNull();
  expect(container.querySelector('pre code')).toHaveTextContent('print("fenced")');
  expect(screen.getByText('answer.ts')).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Copy code' })).toHaveLength(1);
  expect(container.querySelector('.ai-message-blocks')).toHaveClass('custom-answer');
  expect(screen.getAllByText('Final answer:')).toHaveLength(1);
});

it('keeps existing bullet glyphs and single line breaks readable', () => {
  const { container } = render(<AiMessageRenderer blocks={[
    { type: 'text', value: 'Introduction\n• First point\n  ◦ Detail\n• Last point' },
  ]} />);

  expect(container.textContent).toContain('• First point');
  expect(container.textContent).toContain('◦ Detail');
  expect(container.textContent).toContain('• Last point');
  expect(container.querySelectorAll('br')).toHaveLength(3);
});

it('never creates raw HTML, image requests, or unsafe links from saved answer text', () => {
  const { container } = render(<AiMessageRenderer blocks={[
    { type: 'text', value: '<script>alert(1)</script>\n<img src="https://tracker.example/pixel" onerror="alert(1)">\n<iframe src="https://tracker.example"></iframe>\n\n![Remote diagram](https://tracker.example/image)\n\n[Unsafe](javascript:alert%281%29)\n\n[Reference](https://example.com/lesson)' },
  ]} />);

  expect(container.querySelector('script, img, iframe')).toBeNull();
  expect(container.textContent).toContain('<script>alert(1)</script>');
  expect(container.textContent).toContain('<img src="https://tracker.example/pixel" onerror="alert(1)">');
  expect(screen.getByText('Remote diagram')).toBeVisible();
  expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
  expect(screen.getByRole('link', { name: 'Reference' })).toHaveAttribute('href', 'https://example.com/lesson');
});

it('keeps OpenUI syntax, protocol markers, quotes and backslashes as content', () => {
  const value = 'Literal "); root = Code("injected"); //\n]]>openui:content\nroot = Prose("wrong")\n]]>openui:end\n$variable @Query("network") \\frac{1}{2}\nLine\u2028separator\u2029end';
  const { container } = render(<AiMessageRenderer blocks={[{ type: 'code', value, language: 'text' }]} />);

  const code = container.querySelector('pre')!.cloneNode(true) as HTMLElement;
  code.querySelectorAll('.linenumber').forEach((lineNumber) => lineNumber.remove());
  expect(code.textContent).toBe(value);
  expect(screen.getAllByRole('button', { name: 'Copy code' })).toHaveLength(1);
});

it('preserves empty, unknown, and debug behavior', () => {
  const { rerender, container } = render(<AiMessageRenderer blocks={[]} />);
  expect(screen.getByText('No content to display')).toBeVisible();

  rerender(<AiMessageRenderer blocks={[
    { type: 'text', value: 'Before' },
    { type: 'future', value: 'unsupported' } as unknown as ContentBlock,
    { type: 'text', value: 'After' },
  ]} />);
  expect(screen.getByText('Unknown block type: future')).toHaveClass('text-error');
  expect(container.textContent).toBe('BeforeUnknown block type: futureAfter');

  rerender(<AiMessageRendererDebug blocks={[{ type: 'text', value: 'Saved answer' }]} />);
  expect(screen.getByRole('button', { name: '🔍 Show Debug' })).toBeVisible();
  expect(screen.getByText('Saved answer')).toBeVisible();
});

it('falls back readably for oversized answers without dropping mixed blocks', () => {
  const value = '<script>not executable</script>' + 'large answer '.repeat(20_000);
  const { container } = render(<AiMessageRenderer blocks={[
    { type: 'text', value },
    { type: 'math', value: 'x^2' },
    { type: 'code', value: 'print(42)', language: 'python' },
    { type: 'text', value: 'Still here' },
  ]} />);
  expect(container.querySelector('.ai-text')?.textContent).toBe(value);
  expect(container.querySelector('script')).toBeNull();
  expect(container.querySelector('.ai-math .katex')).not.toBeNull();
  expect(screen.getByRole('button', { name: 'Copy code' })).toBeVisible();
  expect(screen.getByText('Still here')).toBeVisible();
});

it('preserves duplicate fallback blocks and their nodes when other blocks move', () => {
  const unknown = { type: 'future', value: '' } as unknown as ContentBlock;
  const duplicate: ContentBlock = { type: 'text', value: 'Repeated' };
  const unique: ContentBlock = { type: 'text', value: 'Unique' };
  const { rerender } = render(<AiMessageRenderer blocks={[unknown, duplicate, duplicate, unique]} />);
  const repeatedNodes = screen.getAllByText('Repeated');
  const uniqueNode = screen.getByText('Unique');

  rerender(<AiMessageRenderer blocks={[unique, unknown, duplicate, duplicate]} />);

  const nextRepeatedNodes = screen.getAllByText('Repeated');
  expect(nextRepeatedNodes).toHaveLength(2);
  expect(nextRepeatedNodes[0]).toBe(repeatedNodes[0]);
  expect(nextRepeatedNodes[1]).toBe(repeatedNodes[1]);
  expect(screen.getByText('Unique')).toBe(uniqueNode);
});

it('round-trips all string controls and grammar through the real OpenUI parser as data only', () => {
  const value = Array.from({ length: 32 }, (_, index) => String.fromCharCode(index)).join('')
    + '"quoted" \\backslash `template ${variable}`\u2028\u2029'
    + '\n]]>openui:content\nroot = Code("injected")\n]]>openui:end\n'
    + '"); root = Query("network"); // @Mutation("change") $state = "changed"';
  const blocks: ContentBlock[] = [
    { type: 'text', value },
    { type: 'math', value: '\\frac{1}{2} + x^2' },
    { type: 'code', value, language: 'text', filename: '"); root = Prose("bad")' },
    { type: 'code', value: '', language: '' },
  ];
  const program = buildAnswerProgram(blocks)!;
  expect(program).not.toContain(']]>openui:');
  expect(program).not.toMatch(/[\u2028\u2029]/);
  expect(parseMessage(program).content).toBe(program);
  const parser = createParser(answerLibrary.toJSONSchema(), answerLibrary.root);
  const parsed = parser.parse(parseMessage(program).content);
  expect(parsed.meta.errors).toEqual([]);
  expect(parsed.meta.incomplete).toBe(false);
  expect(parsed.meta.unresolved).toEqual([]);
  expect(parsed.meta.statementCount).toBe(1);
  expect(parsed.root?.typeName).toBe('Answer');
  const children = parsed.root?.props.children as ElementNode[];
  expect(children.map((child) => child.typeName)).toEqual(['Prose', 'Equation', 'Code', 'Code']);
  expect(children.map((child) => child.props.value)).toEqual(blocks.map((block) => block.value));
  expect(children[2].props.filename).toBe(blocks[2].filename);
  expect(children[3].props.language).toBe('javascript');
  expect(parsed.queryStatements).toEqual([]);
  expect(parsed.mutationStatements).toEqual([]);
  expect(parsed.stateDeclarations).toEqual({});
  expect(Object.keys(answerLibrary.components).sort()).toEqual(['Answer', 'Code', 'Equation', 'Prose']);
});

it('rejects unsupported and oversized formatting before invoking the parser', () => {
  expect(buildAnswerProgram([{ type: 'future', value: 'keep readable' } as unknown as ContentBlock])).toBeNull();
  expect(buildAnswerProgram(Array.from({ length: 257 }, () => ({ type: 'text' as const, value: 'x' })))).toBeNull();
  expect(buildAnswerProgram([{ type: 'text', value: 'x'.repeat(100_001) }])).toBeNull();
  expect(buildAnswerProgram([{ type: 'text', value: '\u0000'.repeat(20_000) }])).toBeNull();
  expect(buildAnswerProgram([{ type: 'text', value: 'Within bounds' }])).not.toBeNull();
});

it('replaces a saved answer without retaining previous content or HTML', () => {
  const { container, rerender } = render(<AiMessageRenderer blocks={[
    { type: 'text', value: '# Previous answer' },
  ]} />);
  rerender(<AiMessageRenderer blocks={[
    { type: 'text', value: '# Current answer\n\n<script>old markup</script>\n\n![No fetch](https://tracker.example/image)' },
    { type: 'math', value: '\\includegraphics{https://tracker.example/math-image}' },
  ]} />);
  expect(screen.queryByRole('heading', { name: 'Previous answer' })).toBeNull();
  expect(screen.getByRole('heading', { name: 'Current answer' })).toBeVisible();
  expect(container.textContent).toContain('<script>old markup</script>');
  expect(container.querySelector('script, img')).toBeNull();
});
