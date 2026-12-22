import type { Draft } from '../services/library';

function validLabel(label: string) {
  if ([...label].length > 60 || label !== label.trim().replace(/\s+/gu, ' ')) return false;
  if (/[<>\p{Cc}\u200b\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/u.test(label)) return false;
  // Ignore blank glyphs when checking for a readable label, but keep emoji sequences intact.
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(label.replace(/[\u115f\u1160\u2800\u3164\uffa0]/gu, ''));
}

function readProcess({ sources, body }: Draft) {
  if (sources.length < 2 || sources.length > 12 || body !== sources.map(s => s.quote).join('\n\n')) return;
  const steps: { from: string; relation: string; to: string }[] = [];
  const seen = new Set<string>();
  for (const [i, source] of sources.entries()) {
    const parts = source.quote?.split(' -> ');
    if (parts?.length !== 3 || !parts.every(validLabel)) return;
    const [from, relation, to] = parts;
    if (from === to || (i && from !== steps[i - 1].to)) return;
    const closesCycle = i === sources.length - 1 && to === steps[0]?.from;
    if (seen.has(to) && !closesCycle) return;
    seen.add(from);
    steps.push({ from, relation, to });
  }
  return steps;
}

export default function ScientificDiagram({ draft }: { draft: Draft }) {
  const steps = readProcess(draft);
  if (!steps) return <p role="alert">The relationship evidence is incomplete or inconsistent.
    Create a new diagram from a single sequence of linked steps.</p>;
  const start = steps[0].from;
  const end = steps[steps.length - 1].to;
  const cycle = start === end;
  const summary = cycle ? `Scientific cycle: ${steps.length} steps returning to ${start}` :
    `Scientific process: ${steps.length} steps from ${start} to ${end}`;
  return <figure>
    <div className="studio-process" role="img" aria-label={summary}>
      <div className="studio-state"><bdi>{start}</bdi></div>
      {steps.map(({ relation, to }, i) => <div key={i}>
        <div className="studio-arrow"><bdi>{relation}</bdi> [{i + 1}]</div>
        <div className="studio-state"><bdi>{to}</bdi>
          {cycle && i === steps.length - 1 && <small className="block">Returns to start</small>}
        </div>
      </div>)}
    </div>
    <figcaption className="mt-5">
      <h3>Process steps</h3>
      <ol aria-label="Process steps" className="list-decimal pl-5">
        {steps.map(({ from, relation, to }, i) => <li key={i}>
          <bdi>{from}</bdi> <bdi>{relation}</bdi> <bdi>{to}</bdi> [{i + 1}]
        </li>)}
      </ol>
      <p className="mt-2 text-sm text-secondary">Arrows follow the cited statements. Check the sources for conditions and exceptions.</p>
    </figcaption>
  </figure>;
}
