import { useState } from 'react';
import { z } from 'zod';
import type { Draft } from '../services/library';
import ReadAloud from './ReadAloud';

const table = z.object({
  rows: z.array(z.object({
    heading: z.string().min(1).refine(s => s.trim() === s && [...s].length <= 100 && !/[:\r\n]/.test(s)),
    value: z.string().refine(s => /^-?(0|[1-9][0-9]{0,8})(\.[0-9]{1,6})?$/.test(s)),
    unit: z.string().min(1).refine(s => [...s].length <= 24 && !/[\s:]/.test(s)),
    sourceIndexes: z.array(z.number().int().nonnegative()).min(1).max(1),
  })).min(2).max(12),
});

function verifiedRows(draft: Draft) {
  const rows = table.safeParse(draft.data).data?.rows;
  if (!rows || new Set(rows.map(r => r.heading.toLowerCase().replace(/\s+/g, ' '))).size !== rows.length) return;
  const lines = rows.map(r => `${r.heading}: ${r.value} ${r.unit}`);
  if (lines.join('\n\n') !== draft.body) return;
  let previousSource = -1;
  let previousLine = -1;
  for (const [i, row] of rows.entries()) {
    const source = row.sourceIndexes[0];
    const line = draft.sources[source]?.quote?.split(/[\r\n]/).indexOf(lines[i]) ?? -1;
    if (row.unit !== rows[0].unit || line < 0 || source < previousSource ||
        (source === previousSource && line <= previousLine)) return;
    previousSource = source;
    previousLine = line;
  }
  return rows;
}

const sliceColor = (i: number) => `hsl(${i * 137.5} 58% 32%)`;

function Plot({ values, mode }: { values: number[]; mode: string }) {
  if (mode === 'Pie') {
    const total = values.reduce((a, b) => a + b, 0);
    let offset = 0;
    return <svg viewBox="-105 -105 210 210" className="mx-auto w-full max-w-60" aria-hidden="true">
      {values.map((v, i) => {
        const angle = offset * 2 * Math.PI - Math.PI / 2;
        offset += v / total;
        const end = offset * 2 * Math.PI - Math.PI / 2;
        const mid = (angle + end) / 2;
        const fill = sliceColor(i);
        if (!v) return null;
        return <g key={i}>
          {v === total ? <circle r="100" fill={fill} /> :
            <path fill={fill} stroke="var(--color-bg-secondary)"
              d={`M0 0 L${100 * Math.cos(angle)} ${100 * Math.sin(angle)} A100 100 0 ${v > total / 2 ? 1 : 0} 1 ${100 * Math.cos(end)} ${100 * Math.sin(end)} Z`} />}
          {v / total >= .055 && <text x={72 * Math.cos(mid)} y={72 * Math.sin(mid)} textAnchor="middle"
            dominantBaseline="central" fill="white" fontSize="13">{i + 1}</text>}
        </g>;
      })}
    </svg>;
  }
  const low = Math.min(0, ...values);
  const range = Math.max(0, ...values) - low || 1;
  const y = (v: number) => 165 - 150 * (v - low) / range;
  const step = 360 / values.length;
  const x = (i: number) => 20 + step * (i + .5);
  return <svg viewBox="0 0 400 195" className="w-full" aria-hidden="true">
    <path d={`M20 ${y(0)}h360`} stroke="currentColor" />
    <text x="4" y={y(0) + 5} fill="currentColor">0</text>
    {mode === 'Line' && <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
      fill="none" stroke="currentColor" strokeWidth="2" />}
    {values.map((v, i) => <g key={i} fill="currentColor">
      {mode === 'Line' ? <circle cx={x(i)} cy={y(v)} r="4" /> :
        <rect x={x(i) - step * .3} width={step * .6} y={Math.min(y(0), y(v))}
          height={Math.abs(y(v) - y(0))} rx="2" />}
      <text x={x(i)} y="188" textAnchor="middle">{i + 1}</text>
    </g>)}
  </svg>;
}

export default function StudioTable({ draft }: { draft: Draft }) {
  const [mode, setMode] = useState('Bar');
  const rows = verifiedRows(draft);
  if (!rows) return <p role="alert">Could not verify this table. Check the source excerpts or generate it again.</p>;
  const values = rows.map(row => Number(row.value));
  const total = values.reduce((a, b) => a + b, 0);
  const pie = total > 0 && values.every(v => v >= 0);
  const chart = mode === 'Pie' && !pie ? 'Bar' : mode;
  return <>
    <label>Chart<select value={chart} onChange={e => setMode(e.target.value)}>
      <option>Bar</option><option>Line</option>{pie && <option>Pie</option>}
    </select></label>
    <figure>
      <div role="img" aria-label={`${chart} chart. ${draft.body.replace(/\n\n/g, '; ')}`}>
        <Plot values={values} mode={chart} />
      </div>
      <figcaption>{chart === 'Pie' ? 'Slices follow table order clockwise from the top. Shares of the displayed total are rounded to one decimal place.' :
        'Numbers below the chart match the table rows.'} Check the excerpts before comparing measurements.</figcaption>
    </figure>
    <table className="w-full table-fixed text-left tabular-nums">
      <caption className="pb-2 font-semibold">{draft.title}</caption>
      <thead><tr><th scope="col">Label</th><th scope="col">Value</th>
        {chart === 'Pie' && <th scope="col">Share</th>}<th scope="col">Source</th></tr></thead>
      <tbody>{rows.map((row, i) => <tr key={row.heading} className="border-t border-control">
        <th scope="row" className="py-2 pr-2">
          {chart === 'Pie' && <span aria-hidden="true" className="mr-1 inline-block size-3 rounded-sm"
            style={{ backgroundColor: sliceColor(i) }} />}
          {i + 1}. {row.heading}
        </th>
        <td>{row.value} {row.unit}</td>
        {chart === 'Pie' && <td>{(values[i] / total * 100).toFixed(1)}%</td>}
        <td>[{row.sourceIndexes[0] + 1}]</td>
      </tr>)}</tbody>
    </table>
    <ReadAloud label="Read aloud" getText={() => draft.body} />
  </>;
}
