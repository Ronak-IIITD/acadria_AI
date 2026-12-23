import type { Draft } from '../services/library';

function parseSet(line?: string) {
  if (!line || [...line].length > 400 || !line.endsWith('}')) return;
  const parts = line.slice(0, -1).split(': {');
  if (parts.length !== 2) return;
  const [name, list] = parts;
  const members = list.split(', ');
  if (members.length > 20 || new Set(members).size !== members.length) return;
  if ([name, ...members].some(s => !s || s !== s.trim() || [...s].length > 60 ||
    /[{},:\p{Cc}\u200b\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/u.test(s))) return;
  return { name, members };
}

export default function StudioVenn({ draft }: { draft: Draft }) {
  const [a, b] = draft.sources;
  const left = parseSet(a?.quote);
  const right = parseSet(b?.quote);
  if (draft.sources.length !== 2 || !left || !right || left.name === right.name ||
      draft.body !== `${a.quote}\n\n${b.quote}`) {
    return <p role="alert">The set evidence is incomplete or inconsistent. Create a new diagram from two complete lists.</p>;
  }

  const regions = [
    { label: `${left.name} only`, members: left.members.filter(m => !right.members.includes(m)) },
    { label: 'Both', members: left.members.filter(m => right.members.includes(m)) },
    { label: `${right.name} only`, members: right.members.filter(m => !left.members.includes(m)) },
  ];
  const [first, both, last] = regions;
  return <figure>
    <svg viewBox="0 0 320 200" className="mx-auto w-full max-w-md" role="img"
      aria-label={`Venn diagram: ${first.label} ${first.members.length}, both ${both.members.length}, ${last.label} ${last.members.length}`}>
      <g fillOpacity=".15" stroke="currentColor" strokeWidth="2">
        <circle cx="100" cy="100" r="96" fill="#0284c7" />
        <circle cx="220" cy="100" r="96" fill="#d97706" />
      </g>
      <g textAnchor="middle" fill="currentColor" fontWeight="600">
        {regions.map(({ members }, i) => <g key={i} transform={`translate(${65 + i * 95} 0)`}>
          <text y="92" fontSize="16">{['A only', 'Both', 'B only'][i]}</text>
          <text y="122" fontSize="26">{members.length}</text>
        </g>)}
      </g>
    </svg>
    <figcaption>
      <p className="text-center">A: {left.name} [1] · B: {right.name} [2]</p>
      <p className="text-center text-sm text-secondary">Numbers show member counts. Areas are schematic.</p>
      <dl className="mt-4 grid gap-3 sm:grid-cols-3 sm:text-center">
        {regions.map(({ label, members }) => <div key={label}>
          <dt className="font-semibold">{label} ({members.length})</dt>
          <dd className="whitespace-pre-wrap">{members.join(', ') || 'None'}</dd>
        </div>)}
      </dl>
    </figcaption>
  </figure>;
}
