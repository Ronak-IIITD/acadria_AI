import './openuiDevtoolsGuard';
import React from 'react';
import { Renderer } from '@openuidev/react-lang';
import CodeCanvas from './CodeCanvas';
import { Equation } from './AiMessageOpenUIContent';
import { answerLibrary } from '../lib/answerLibrary';
import { buildAnswerProgram } from '../lib/buildAnswerProgram';
import type { ContentBlock } from './AiMessageRenderer';

function Fallback({ blocks }: { blocks: ContentBlock[] }) {
  const occurrences = new Map<string, number>();
  return <div className="min-w-0 space-y-3">{blocks.map((block) => {
    const identity = JSON.stringify([block.type, block.value, block.language, block.filename]);
    const occurrence = occurrences.get(identity) || 0;
    occurrences.set(identity, occurrence + 1);
    const key = `${identity}:${occurrence}`;
    if (block.type === 'text') return <div key={key} className="ai-text whitespace-pre-wrap text-base leading-relaxed [overflow-wrap:anywhere]" style={{ lineHeight: '1.6' }}>{block.value}</div>;
    if (block.type === 'math') return <Equation key={key} value={block.value} />;
    if (block.type === 'code') return <CodeCanvas key={key} code={block.value} language={block.language || 'javascript'} filename={block.filename} />;
    return <div key={key} className="text-error  text-xs">Unknown block type: {block.type}</div>;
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
