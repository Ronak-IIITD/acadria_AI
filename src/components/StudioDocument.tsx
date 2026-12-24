import { useState } from 'react';
import { calculateNextReview } from '../domain/studyTypes';
import { deckData, sectionsData, type Draft, type Source } from '../services/library';
import ReadAloud from './ReadAloud';
import StudioMedia from './StudioMedia';
import StudioTable from './StudioTable';
import StudioVenn from './StudioVenn';
import ScientificDiagram from './ScientificDiagram';
import './StudioConceptGraph.css';

function Branch({ heading, children }: { heading: string; children: React.ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  return <li>
    <button type="button" className="studio-state" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <span aria-hidden="true">{expanded ? '−' : '+'} </span><bdi>{heading}</bdi>
    </button>
    {expanded && children}
  </li>;
}

export function References({ sources, onSource, indexes }: {
  sources: Source[]; onSource: (source: Source) => void; indexes?: number[];
}) {
  if (!sources.length) return null;
  return <ol className="studio-evidence">
    {(indexes ?? sources.map((_, i) => i)).map(i => {
      const ref = sources[i];
      if (!ref) return null;
      const title = ref.title + (ref.page_index != null ? `, page ${ref.page_index + 1}` : '');
      const repeated = sources.some((s, j) => j !== i && s.title === ref.title && s.page_index === ref.page_index);
      return <li key={i}>
        <button aria-label={`Open ${title}${repeated ? `, reference ${i + 1}` : ''}`} onClick={() => onSource(ref)}>[{i + 1}] {title}</button>
        {ref.quote && <blockquote>{ref.quote}</blockquote>}
      </li>;
    })}
  </ol>;
}

export default function StudioDocument({ draft, onSource, update }: {
  draft: Draft; onSource: (source: Source) => void; update?: (draft: Draft) => void;
}) {
  const [slide, setSlide] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const refs = { sources: draft.sources, onSource };
  if (draft.kind === 'scientific') return <>
    <ScientificDiagram draft={draft} />
    <References {...refs} />
  </>;
  if (draft.kind === 'venn') return <>
    <StudioVenn draft={draft} />
    <References {...refs} />
  </>;
  if (draft.kind === 'table' && (draft.sources.length || draft.data)) return <>
    <StudioTable draft={draft} />
    <References {...refs} />
  </>;
  const deck = deckData.safeParse(draft.data).data;
  if (draft.kind === 'cards' && deck) {
    const due = deck.cards.filter(card => !card.nextReviewDate || Date.parse(card.nextReviewDate) <= Date.now());
    const card = due[0];
    if (!card) return <p>All caught up. Next review: {new Date(Math.min(...deck.cards.map(c =>
      Date.parse(c.nextReviewDate!)))).toLocaleString()}</p>;
    function rate(quality: number) {
      const review = calculateNextReview({
        ...card, id: String(deck!.cards.indexOf(card)), documentId: draft.sources[0]?.document_id,
        created: new Date(), nextReviewDate: new Date(), difficulty: 0,
        interval: card.interval ?? 1, repetitions: card.repetitions ?? 0, easeFactor: card.easeFactor ?? 2.5,
      }, quality);
      const { interval, repetitions, easeFactor, nextReviewDate } = review;
      update?.({ ...draft, data: { cards: deck!.cards.map(c => c !== card ? c :
        { ...card, interval, repetitions, easeFactor, nextReviewDate: nextReviewDate.toISOString() }) } });
      setRevealed(false);
    }
    return <>
      <p>{due.length} of {deck.cards.length} due</p>
      <h3>{card.front}</h3>
      {!revealed ? <button className="button-ghost" onClick={() => setRevealed(true)}>Show answer</button> : <>
        <div>{card.back}</div>
        <References {...refs} indexes={card.sourceIndexes} />
        {update && <div className="study-actions">
          <button onClick={() => rate(1)}>Again</button>
          <button onClick={() => rate(3)}>Hard</button>
          <button onClick={() => rate(4)}>Good</button>
          <button onClick={() => rate(5)}>Easy</button>
        </div>}
      </>}
    </>;
  }
  const sections = ['note', 'task', 'attempt', 'quiz', 'cards', 'space'].includes(draft.kind)
    ? undefined : sectionsData.safeParse(draft.data).data?.sections;
  const graph = draft.kind === 'mindmap';
  const invalidBranch = graph && sections?.some(({ heading, text, sourceIndexes: ids }) =>
    !heading.trim() || !text.trim() || !ids?.length || new Set(ids).size !== ids.length ||
    ids.some(i => !draft.sources[i]?.quote?.trim()));
  if (!sections || invalidBranch || sections.map(s => `${s.heading}\n${s.text}`).join('\n\n') !== draft.body) return <>
    <div className="whitespace-pre-wrap">{draft.body}</div>
    <References {...refs} />
    {graph && <ReadAloud label="Read aloud" getText={() => draft.body} />}
  </>;
  if (graph) return <>
    <section className="studio-graph" aria-label={`Concept graph: ${draft.title}`}>
      <h3 className="studio-state"><bdi>{draft.title}</bdi></h3>
      <ul aria-label="Relationships">
        {sections.map(({ heading, text, sourceIndexes }, i) => <Branch key={i} heading={heading}>
          <p className="whitespace-pre-wrap mt-2">{text}</p>
          <References {...refs} indexes={sourceIndexes} />
        </Branch>)}
      </ul>
    </section>
    <ReadAloud label="Read aloud" getText={() => draft.body} />
  </>;
  const slides = draft.kind === 'slides';
  const completed = Array.isArray(draft.data?.completed) ? draft.data.completed : [];
  return <>
    {slides && <div className="studio-row">
      <button disabled={!slide} onClick={() => setSlide(slide - 1)}>Previous</button>
      <span>Slide {slide + 1} of {sections.length}</span>
      <button disabled={slide === sections.length - 1} onClick={() => setSlide(slide + 1)}>Next</button>
    </div>}
    {sections.map((section, i) => {
      if (slides && slide !== i) return null;
      const content = <>
        <div className="whitespace-pre-wrap">{section.text}</div>
        <References {...refs} indexes={section.sourceIndexes} />
      </>;
      if (draft.kind === 'faq') return <details key={i}>
        <summary>{section.heading}</summary>{content}
      </details>;
      return <section key={i}>
        <h3>{section.heading}</h3>{content}
        {draft.kind === 'plan' && update && <label>
          <input type="checkbox" checked={completed.includes(i)} onChange={event =>
            update({ ...draft, data: { ...draft.data, completed: event.target.checked ?
              [...completed, i] : completed.filter(id => id !== i) } })} /> Mark step {i + 1} complete
        </label>}
      </section>;
    })}
    <ReadAloud label="Read aloud" getText={() => draft.body} />
    {(draft.kind === 'slides' || draft.kind === 'podcast') &&
      <StudioMedia key={draft.kind + draft.body} kind={draft.kind} sections={sections} />}
  </>;
}
