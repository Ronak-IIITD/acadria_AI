import './openuiDevtoolsGuard';
import React from 'react';
import { createLibrary, defineComponent, Renderer, useRenderNode } from '@openuidev/react-lang';
import { z } from 'zod/v4';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import type { Root } from 'mdast';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import CodeCanvas from './CodeCanvas';
import type { ContentBlock } from './AiMessageRenderer';

// Keep saved HTML literal and soft line breaks visible without interpreting either as markup.
function readableText() {
  return (tree: Root) => {
    type Node = { type: string; value?: string; children?: Node[] };
    function visit(node: Node) {
      if (!node.children) return;
      node.children = node.children.flatMap((child) => {
        if (child.type === 'html') child.type = 'text';
        if (child.type === 'text') {
          return (child.value || '').split('\n').flatMap((value, index) =>
            index ? [{ type: 'break' }, { type: 'text', value }] : [{ type: 'text', value }]
          );
        }
        visit(child);
        return [child];
      });
    }
    visit(tree);
  };
}

const markdownComponents: Components = {
  h1: ({ children }) => <h1 className="mb-3 mt-6 text-xl font-semibold tracking-tight first:mt-0">{children}</h1>,
  h2: ({ children }) => <h2 className="mb-2 mt-5 text-lg font-semibold tracking-tight first:mt-0">{children}</h2>,
  h3: ({ children }) => <h3 className="mb-2 mt-4 text-base font-semibold first:mt-0">{children}</h3>,
  h4: ({ children }) => <h4 className="mb-2 mt-4 font-semibold first:mt-0">{children}</h4>,
  h5: ({ children }) => <h5 className="mb-2 mt-4 font-semibold first:mt-0">{children}</h5>,
  h6: ({ children }) => <h6 className="mb-2 mt-4 font-semibold first:mt-0">{children}</h6>,
  p: ({ children }) => <p className="my-3 whitespace-pre-wrap first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-3 list-disc space-y-1 pl-6">{children}</ul>,
  ol: ({ children, start }) => <ol start={start} className="my-3 list-decimal space-y-1 pl-6">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="my-4 rounded-lg border border-gray-300 p-4 text-gray-600 dark:border-gray-600 dark:text-gray-300">{children}</blockquote>,
  hr: () => <hr className="my-5 border-gray-200 dark:border-gray-700" />,
  a: ({ children, href }) => href
    ? <a href={href} className="rounded-sm underline decoration-gray-400 underline-offset-4 hover:decoration-current focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">{children}</a>
    : <span>{children}</span>,
  img: ({ alt }) => <span>{alt || 'Image omitted'}</span>,
  table: ({ children }) => (
    <div role="region" aria-label="Answer table" tabIndex={0} className="my-4 max-w-full overflow-x-auto rounded-lg border border-gray-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 dark:border-gray-700">
      <table className="w-full border-collapse text-left text-base">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-gray-50 dark:bg-gray-800/60">{children}</thead>,
  th: ({ children, style }) => <th scope="col" style={style} className="border-b border-gray-200 px-4 py-2.5 font-semibold dark:border-gray-700">{children}</th>,
  td: ({ children, style }) => <td style={style} className="border-b border-gray-100 px-4 py-2.5 align-top dark:border-gray-800">{children}</td>,
  pre: ({ children }) => <pre tabIndex={0} aria-label="Code example" className="my-4 max-w-full overflow-x-auto rounded-lg border border-gray-200 bg-gray-50 p-4 text-xs leading-relaxed dark:border-gray-700 dark:bg-gray-900/60 [&>code]:bg-transparent [&>code]:p-0">{children}</pre>,
  code: ({ children, className }) => <code className={`rounded bg-gray-100 px-1 py-0.5 font-mono text-[0.9em] dark:bg-gray-800 ${className || ''}`}>{children}</code>,
};

function Prose({ value }: { value: string }) {
  return (
    <div className="ai-text min-w-0 text-base leading-relaxed [overflow-wrap:anywhere] [&_.katex-display]:max-w-full [&_.katex-display]:overflow-x-auto" style={{ lineHeight: '1.6' }}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath, readableText]}
        rehypePlugins={[[rehypeKatex, { trust: false, strict: false }]]}
        components={markdownComponents}
      >{value}</ReactMarkdown>
    </div>
  );
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]!);
}

function Equation({ value }: { value: string }) {
  let html: string;
  try {
    html = katex.renderToString(value, {
      throwOnError: false,
      displayMode: true,
      strict: false,
      trust: false,
    });
  } catch {
    console.error('KaTeX rendering error');
    html = `<pre class="katex-error">${escapeHtml(value)}</pre>`;
  }
  return <div className="ai-math my-4 min-w-0 overflow-x-auto" dangerouslySetInnerHTML={{ __html: html }} />;
}

const ProseComponent = defineComponent({
  name: 'Prose',
  description: 'Safe Markdown text.',
  props: z.object({ value: z.string() }),
  component: ({ props }) => <Prose value={props.value} />,
});

const EquationComponent = defineComponent({
  name: 'Equation',
  description: 'A display equation.',
  props: z.object({ value: z.string() }),
  component: ({ props }) => <Equation value={props.value} />,
});

const CodeComponent = defineComponent({
  name: 'Code',
  description: 'A code canvas.',
  props: z.object({ value: z.string(), language: z.string(), filename: z.string().optional() }),
  component: ({ props }) => <CodeCanvas code={props.value} language={props.language} filename={props.filename} />,
});

const Answer = defineComponent({
  name: 'Answer',
  description: 'An ordered answer containing prose, equations, and code.',
  props: z.object({ children: z.array(z.union([ProseComponent.ref, EquationComponent.ref, CodeComponent.ref])) }),
  component: ({ props }) => {
    const renderNode = useRenderNode();
    return <div className="min-w-0 space-y-3">{renderNode(props.children)}</div>;
  },
});

export const answerLibrary = createLibrary({
  root: 'Answer',
  components: [Answer, ProseComponent, EquationComponent, CodeComponent],
});

export function buildAnswerProgram(blocks: ContentBlock[]): string | null {
  // shortcut: cap local formatting at 256 blocks / 100k characters; use a worker if larger answers become common.
  if (blocks.length > 256) return null;
  let size = 0;
  for (const block of blocks) {
    if (!['text', 'math', 'code'].includes(block.type) || typeof block.value !== 'string'
      || (block.language !== undefined && typeof block.language !== 'string')
      || (block.filename !== undefined && typeof block.filename !== 'string')) return null;
    size += block.value.length + (block.language?.length || 0) + (block.filename?.length || 0);
    if (size > 100_000) return null;
  }
  // OpenUI's message markers are scanned before strings; escape ">" and JS line separators too.
  const string = (value: string) => JSON.stringify(value).replace(/[>\u2028\u2029]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const children = blocks.map((block) => {
    if (block.type === 'text') return `Prose(${string(block.value)})`;
    if (block.type === 'math') return `Equation(${string(block.value)})`;
    return `Code(${string(block.value)},${string(block.language || 'javascript')},${block.filename === undefined ? 'null' : string(block.filename)})`;
  });
  const program = `root = Answer([${children.join(',')}])`;
  return program.length <= 100_000 ? program : null;
}

function Fallback({ blocks }: { blocks: ContentBlock[] }) {
  return <div className="min-w-0 space-y-3">{blocks.map((block, index) => {
    if (block.type === 'text') return <div key={index} className="ai-text whitespace-pre-wrap text-base leading-relaxed [overflow-wrap:anywhere]" style={{ lineHeight: '1.6' }}>{block.value}</div>;
    if (block.type === 'math') return <Equation key={index} value={block.value} />;
    if (block.type === 'code') return <CodeCanvas key={index} code={block.value} language={block.language || 'javascript'} filename={block.filename} />;
    return <div key={index} className="text-red-500 dark:text-red-400 text-xs">Unknown block type: {block.type}</div>;
  })}</div>;
}

export function OpenUIAnswer({ blocks }: { blocks: ContentBlock[] }) {
  const program = React.useMemo(() => buildAnswerProgram(blocks), [blocks]);
  const [failedProgram, setFailedProgram] = React.useState<string | null>(null);
  if (!program || failedProgram === program) return <Fallback blocks={blocks} />;
  return <Renderer
    response={program}
    library={answerLibrary}
    isStreaming={false}
    publishObservability={false}
    onError={(errors) => { if (errors.length) setFailedProgram(program); }}
  />;
}
