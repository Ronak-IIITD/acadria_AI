import './openuiDevtoolsGuard';
import { useRenderNode, type ComponentRenderProps } from '@openuidev/react-lang';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import type { Root } from 'mdast';
import katex from 'katex';
import 'katex/dist/katex.min.css';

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
  blockquote: ({ children }) => <blockquote className="my-4 rounded-lg border border-control p-4 text-secondary  ">{children}</blockquote>,
  hr: () => <hr className="my-5 border-default " />,
  a: ({ children, href }) => href
    ? <a href={href} className="rounded-sm underline decoration-gray-400 underline-offset-4 hover:decoration-current focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">{children}</a>
    : <span>{children}</span>,
  img: ({ alt }) => <span>{alt || 'Image omitted'}</span>,
  table: ({ children }) => (
    <div role="region" aria-label="Answer table" tabIndex={0} className="my-4 max-w-full overflow-x-auto rounded-lg border border-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ">
      <table className="w-full border-collapse text-left text-base">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-sidebar ">{children}</thead>,
  th: ({ children, style }) => <th scope="col" style={style} className="border-b border-default px-4 py-2.5 font-semibold ">{children}</th>,
  td: ({ children, style }) => <td style={style} className="border-b border-default px-4 py-2.5 align-top ">{children}</td>,
  pre: ({ children }) => <pre tabIndex={0} aria-label="Code example" className="my-4 max-w-full overflow-x-auto rounded-lg border border-default bg-sidebar p-4 text-xs leading-relaxed   [&>code]:bg-transparent [&>code]:p-0">{children}</pre>,
  code: ({ children, className }) => <code className={`rounded bg-sidebar px-1 py-0.5 font-mono text-[0.9em]  ${className || ''}`}>{children}</code>,
};

export function Prose({ value }: { value: string }) {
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

export function Equation({ value }: { value: string }) {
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

export function AnswerContent({ props }: ComponentRenderProps<{ children: unknown[] }>) {
  const renderNode = useRenderNode();
  return <div className="min-w-0 space-y-3">{renderNode(props.children)}</div>;
}
