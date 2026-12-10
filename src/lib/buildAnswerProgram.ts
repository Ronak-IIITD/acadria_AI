import type { ContentBlock } from '../components/AiMessageRenderer';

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
