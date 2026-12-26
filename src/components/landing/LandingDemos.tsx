import { useId, useState } from 'react';
import { ArrowRight, BookOpen, Check, Clock, FileText, Layers, MessageSquareText, Network, Play, Quote, RotateCcw, Save, TriangleAlert } from 'lucide-react';
import { GlassButton } from '../liquid-glass/Glass';

const sample = {
  title: 'Computer networks · Lecture 4: Reliable delivery',
  passage: 'If an acknowledgment does not arrive before the retransmission timeout expires, the sender retransmits the unacknowledged segment.',
  anchor: 'Page 4 · Reliable delivery',
};

const sampleQuestions = [
  {
    id: 'retransmit',
    question: 'Why does TCP retransmit a segment?',
    answer: 'TCP retransmits a segment when the sender has not received an acknowledgment before its retransmission timer expires. The timer is estimated from recent round-trip times, so recovery does not wait indefinitely.',
    excerpt: sample.passage,
    anchor: sample.anchor,
  },
  {
    id: 'ack',
    question: 'What does an acknowledgment confirm?',
    answer: 'An acknowledgment tells the sender that the receiver has received the bytes up to a particular sequence number. A cumulative acknowledgment confirms a contiguous run of data in one message.',
    excerpt: 'A cumulative acknowledgment confirms receipt of all bytes up to its sequence number.',
    anchor: sample.anchor,
  },
] as const;

/** The same lecture appears in every demonstration; only the visitor’s choices change. */
export const SampleWorkspace = () => {
  const [questionId, setQuestionId] = useState<string>(sampleQuestions[0].id);
  const [cited, setCited] = useState(false);
  const active = sampleQuestions.find(item => item.id === questionId) ?? sampleQuestions[0];
  const status = useId();

  return (
    <figure className="landing-demo landing-workspace" aria-labelledby="landing-demo-caption">
      <div className="landing-demo-chrome">
        <span className="landing-demo-brand"><BookOpen size={17} aria-hidden="true" /> Acadira AI <span aria-hidden="true">/</span> Study workspace</span>
        <span className="landing-demo-badge">Interactive sample</span>
      </div>
      <div className="landing-demo-body">
        <aside className="landing-demo-rail" aria-label="Sample sources">
          <div className="landing-demo-rail-title"><span>Sources</span><span>2 selected</span></div>
          <div className="landing-demo-file is-selected"><FileText size={17} aria-hidden="true" /><span><strong>Lecture 4 · Reliable delivery.pdf</strong><small>Computer networks</small></span><Check size={15} aria-label="Selected" /></div>
          <div className="landing-demo-file is-selected"><MessageSquareText size={17} aria-hidden="true" /><span><strong>Lecture 4 transcript.txt</strong><small>Recorded notes</small></span><Check size={15} aria-label="Selected" /></div>
          <p className="landing-demo-hint">Illustrative lecture material. Ask a question or open the cited passage.</p>
        </aside>
        <div className="landing-demo-tutor">
          <div className="landing-demo-question-list" role="group" aria-label="Sample questions to ask">
            <span className="landing-demo-eyebrow">Ask about this lecture</span>
            {sampleQuestions.map(item => (
              <button
                key={item.id}
                type="button"
                className="landing-demo-question"
                aria-pressed={active.id === item.id}
                onClick={() => { setQuestionId(item.id); setCited(false); }}
              >
                {item.question}
              </button>
            ))}
          </div>
          <div className="landing-demo-answer" aria-live="polite">
            <span className="landing-demo-eyebrow"><MessageSquareText size={15} aria-hidden="true" /> From your selected sources</span>
            <p>{active.answer}</p>
            <button type="button" className="landing-demo-citation" aria-expanded={cited} aria-controls={`${status}-excerpt`} onClick={() => setCited(true)}>
              <Quote size={15} aria-hidden="true" /> Cited passage · {active.anchor}
            </button>
            <p id={status} className="sr-only" role="status">{cited ? `Passage highlighted: ${active.anchor}` : ''}</p>
          </div>
        </div>
        <aside id={`${status}-excerpt`} className={`landing-demo-evidence${cited ? ' is-cited' : ''}`} aria-label="Cited passage">
          <div className="landing-demo-evidence-label"><FileText size={16} aria-hidden="true" /> Your source <span>{active.anchor}</span></div>
          <blockquote>{active.excerpt}</blockquote>
          {cited && <p className="landing-demo-highlight-note" role="status"><Check size={15} aria-hidden="true" /> Highlighted from the answer’s citation</p>}
          <p className="landing-demo-note">Select a question, then open its citation to see the exact supporting sentence.</p>
        </aside>
      </div>
      <figcaption id="landing-demo-caption">Meet the workspace · illustrative computer networks lecture, not student data.</figcaption>
    </figure>
  );
};

export const StudySequence = () => {
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const [answer, setAnswer] = useState<'wrong' | 'right' | null>(null);
  const status = useId();

  const go = (next: number) => {
    if (next === 1 && !selected) return;
    if (next === 2 && (!selected || !noteSaved)) return;
    setStep(next);
  };

  return (
    <div className="landing-sequence" data-landing-reveal>
      <figure className="landing-sequence-stage" aria-label="One lecture through selecting, saving and recall">
        <div className="landing-sequence-source"><FileText size={18} aria-hidden="true" /><span><strong>Lecture 4 · Reliable delivery.pdf</strong><small>Computer networks · selected source</small></span></div>
        {step === 0 && (
          <div className="landing-sequence-panel">
            <span className="landing-demo-eyebrow">1 · Select a passage</span>
            <button type="button" className={`landing-passage${selected ? ' is-selected' : ''}`} aria-pressed={selected} onClick={() => setSelected(true)}>
              “If an acknowledgment does not arrive before the retransmission timeout expires, the sender retransmits the unacknowledged segment.”
            </button>
            <p className="landing-demo-note">{selected ? 'Passage selected. You can save it as a cited note.' : 'Select the sentence you want to keep.'}</p>
            <button type="button" className="landing-sequence-next" disabled={!selected} onClick={() => go(1)}>Save it as a note <ArrowRight size={16} aria-hidden="true" /></button>
          </div>
        )}
        {step === 1 && (
          <div className="landing-sequence-panel">
            <span className="landing-demo-eyebrow">2 · Keep the source with it</span>
            <div className="landing-note-preview">
              <strong>Why TCP resends</strong>
              <p>Timeout expires before an acknowledgment arrives → resend the unacknowledged segment.</p>
              <small>Source · Reliable delivery, Page 4</small>
            </div>
            {noteSaved ? (
              <>
                <p className="landing-sequence-success" role="status"><Check size={16} aria-hidden="true" /> Note saved with its citation.</p>
                <button type="button" className="landing-sequence-next" onClick={() => go(2)}>Answer a question about it <ArrowRight size={16} aria-hidden="true" /></button>
              </>
            ) : (
              <button type="button" className="landing-sequence-next" onClick={() => setNoteSaved(true)}><Save size={16} aria-hidden="true" /> Save the note</button>
            )}
          </div>
        )}
        {step === 2 && (
          <div className="landing-sequence-panel">
            <span className="landing-demo-eyebrow">3 · Check your understanding</span>
            <p className="landing-sequence-question">What causes the sender to retransmit an unacknowledged segment?</p>
            <div className="landing-choice-list">
              <button type="button" aria-pressed={answer === 'wrong'} onClick={() => setAnswer('wrong')}>The receiver sends a new connection request</button>
              <button type="button" aria-pressed={answer === 'right'} onClick={() => setAnswer('right')}>The retransmission timer expires</button>
            </div>
            {answer === 'right' && <p className="landing-sequence-success" role="status"><Check size={16} aria-hidden="true" /> Correct. The saved note and Page 4 support this answer.</p>}
            {answer === 'wrong' && <p className="landing-sequence-miss" role="status"><TriangleAlert size={16} aria-hidden="true" /> Not quite. Re-read the selected passage above.</p>}
            <button type="button" className="landing-sequence-next" onClick={() => { setStep(0); setSelected(false); setNoteSaved(false); setAnswer(null); }}><RotateCcw size={16} aria-hidden="true" /> Try the sequence again</button>
          </div>
        )}
        <p id={status} className="landing-sequence-step-label" aria-live="polite">Step {step + 1} of 3</p>
      </figure>
      <ol className="landing-sequence-steps">
        {[
          ['Choose the passage that matters', 'Select a sentence from your lecture and keep it beside the question you want to answer.'],
          ['Save a cited note', 'Your words stay linked to the page, so revisiting the idea brings the evidence with it.'],
          ['Check the idea', 'Answer a question from the same material. A missed idea becomes tomorrow’s review.'],
        ].map(([title, copy], index) => (
          <li key={title} data-active={index === step}>
            <button type="button" onClick={() => { setStep(index); }} aria-current={index === step ? 'step' : undefined}
              disabled={(index === 1 && !selected) || (index === 2 && (!selected || !noteSaved))}>
              <span className="landing-sequence-dot" aria-hidden="true">{index + 1}</span>
              <span><strong>{title}</strong><small>{copy}</small></span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
};

export const ActiveRecallDemo = () => {
  const [scheduled, setScheduled] = useState(false);
  const [recalled, setRecalled] = useState(false);
  const [retry, setRetry] = useState<'wrong' | 'right' | null>(null);
  const headingId = useId();

  return (
    <section id="review" tabIndex={-1} className="landing-recall" aria-labelledby={headingId}>
      <div className="landing-container landing-recall-grid">
        <div className="landing-recall-copy" data-landing-reveal>
          <span className="landing-kicker">Active recall</span>
          <h2 id={headingId}>A missed answer is a place to begin.</h2>
          <p>Practice does more than mark a right and wrong. A missed idea keeps its explanation, its source and a review time, so returning tomorrow has a purpose.</p>
          <div className="landing-recall-actions">
            <GlassButton tone="clear" className="landing-recall-button" onClick={() => { setScheduled(true); setRetry(null); setRecalled(false); }} disabled={scheduled && !recalled}>
              {scheduled ? 'Review scheduled' : 'Schedule this review'} {scheduled ? <Check size={17} aria-hidden="true" /> : <Clock size={17} aria-hidden="true" />}
            </GlassButton>
            {scheduled && <button type="button" className="landing-text-action" onClick={() => { setScheduled(false); setRetry(null); setRecalled(false); }}>Reset example</button>}
          </div>
        </div>
        <div className="landing-recall-board" data-landing-reveal>
          <div className="landing-recall-question">
            <span className="landing-demo-eyebrow">Question · Reliable delivery</span>
            <h3>In TCP, what causes an unacknowledged segment to be sent again?</h3>
            <p className="landing-answer-missed"><TriangleAlert size={16} aria-hidden="true" /><span><strong>Your answer:</strong> The receiver sends a new connection request</span></p>
            <span className="landing-state-chip is-amber">Missed concept · Retransmission timeout</span>
          </div>
          <div className="landing-recall-explanation">
            <span className="landing-demo-eyebrow"><MessageSquareText size={15} aria-hidden="true" /> Explanation from your source</span>
            <p>“The sender retransmits when its retransmission timer expires without an acknowledgment. The timeout adapts to observed round-trip times.”</p>
            <span className="landing-recall-source"><FileText size={14} aria-hidden="true" /> Reliable delivery · Page 4</span>
          </div>
          {scheduled && !recalled && (
            <div className="landing-review-card" role="status">
              <div><span className="landing-state-chip is-amber">Due today</span><strong>Retransmission timeout</strong><small>One missed question · linked to Page 4</small></div>
              <div className="landing-retry">
                <p>Try it once more without looking:</p>
                <div className="landing-choice-list">
                  <button type="button" aria-pressed={retry === 'wrong'} onClick={() => setRetry('wrong')}>The routing table changes</button>
                  <button type="button" aria-pressed={retry === 'right'} onClick={() => { setRetry('right'); setRecalled(true); }}>The retransmission timer expires</button>
                </div>
                {retry === 'wrong' && <p className="landing-answer-missed"><TriangleAlert size={15} aria-hidden="true" /> Look back at the cited sentence, then try again.</p>}
              </div>
            </div>
          )}
          {recalled && (
            <div className="landing-review-success" role="status">
              <span className="landing-state-chip is-moss"><Check size={15} aria-hidden="true" /> Recalled</span>
              <p><strong>Next review scheduled later.</strong> The explanation and source stay attached to this concept.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

const toolViews = [
  { id: 'notes', label: 'Notes', icon: BookOpen },
  { id: 'cards', label: 'Flashcards', icon: Layers },
  { id: 'map', label: 'Concept map', icon: Network },
  { id: 'media', label: 'Media', icon: Play },
] as const;

export const StudyToolsDemo = () => {
  const [view, setView] = useState<(typeof toolViews)[number]['id']>('notes');
  const [timestampOpen, setTimestampOpen] = useState(false);
  const id = useId();

  return (
    <section className="landing-tools-section" aria-labelledby={`${id}-title`}>
      <div className="landing-container">
        <div className="landing-section-heading" data-landing-reveal>
          <div>
            <span className="landing-kicker">Study Studio</span>
            <h2 id={`${id}-title`}>One lecture. More than one way in.</h2>
          </div>
          <p>Keep the same material at the centre and change how you work with it: notes for structure, cards for recall, a map for connections and media for the recording.</p>
        </div>
        <div className="landing-tools-shell" data-landing-reveal>
          <div className="landing-tools-tabs" role="tablist" aria-label="Study tools for the sample lecture">
            {toolViews.map(({ id: tab, label, icon: Icon }) => (
              <button
                key={tab}
                type="button"
                role="tab"
                id={`${id}-${tab}-tab`}
                aria-selected={view === tab}
                aria-controls={`${id}-panel`}
                tabIndex={view === tab ? 0 : -1}
                onClick={() => setView(tab)}
                onKeyDown={(event) => {
                  const index = toolViews.findIndex(item => item.id === view);
                  const next = event.key === 'ArrowRight' ? (index + 1) % toolViews.length
                    : event.key === 'ArrowLeft' ? (index - 1 + toolViews.length) % toolViews.length : -1;
                  if (next < 0) return;
                  event.preventDefault();
                  setView(toolViews[next].id);
                  document.getElementById(`${id}-${toolViews[next].id}-tab`)?.focus();
                }}
              >
                <Icon size={17} aria-hidden="true" /> {label}
              </button>
            ))}
          </div>
          <div id={`${id}-panel`} className="landing-tools-panel" role="tabpanel" aria-labelledby={`${id}-${view}-tab`}>
            <div className="landing-tools-source"><FileText size={16} aria-hidden="true" /> Lecture 4 · Reliable delivery.pdf <span>Selected source</span></div>
            {view === 'notes' && (
              <article className="landing-tool-example">
                <h3>Retransmission, explained</h3>
                <p>TCP keeps a copy of sent bytes until the receiver acknowledges them. A timer starts for unacknowledged data; if the acknowledgment does not arrive before the timer expires, the sender sends the segment again.</p>
                <ul>
                  <li>The timer adapts to measured round-trip time.</li>
                  <li>The receiver uses sequence numbers to reassemble ordered data.</li>
                </ul>
                <p className="landing-tool-citation"><Quote size={14} aria-hidden="true" /> Linked excerpt · Reliable delivery, Page 4</p>
              </article>
            )}
            {view === 'cards' && (
              <article className="landing-tool-example landing-tool-card">
                <span className="landing-demo-eyebrow">Flashcard · from the selected source</span>
                <h3>What triggers a TCP retransmission?</h3>
                <p className="landing-tool-answer">The retransmission timer expires without an acknowledgment.</p>
                <p className="landing-tool-citation"><Quote size={14} aria-hidden="true" /> Source · Reliable delivery, Page 4</p>
              </article>
            )}
            {view === 'map' && (
              <article className="landing-tool-example">
                <h3>Reliable delivery</h3>
                <div className="landing-concept-map" role="img" aria-label="Concept map: reliable delivery branches into sequence numbers, acknowledgments and retransmission timeout">
                  <div className="landing-map-node is-root">Reliable delivery</div>
                  <div className="landing-map-branches">
                    <div className="landing-map-node">Sequence numbers<small>Order received bytes</small></div>
                    <div className="landing-map-node">Acknowledgments<small>Confirm receipt</small></div>
                    <div className="landing-map-node is-amber">Retransmission timeout<small>Resend if no ACK</small></div>
                  </div>
                </div>
                <p className="landing-tool-citation"><Quote size={14} aria-hidden="true" /> Every node links back to the selected source</p>
              </article>
            )}
            {view === 'media' && (
              <article className="landing-tool-example">
                <h3>Reliable delivery · lecture recording</h3>
                <div className="landing-transcript-row">
                  <button type="button" className="landing-timestamp" aria-expanded={timestampOpen} onClick={() => setTimestampOpen(open => !open)}>
                    <Play size={15} aria-hidden="true" /> 04:12
                  </button>
                  <p>“…if no acknowledgment arrives before that timer expires, the sender retransmits the segment.”</p>
                </div>
                {timestampOpen && <p className="landing-tool-citation" role="status"><Clock size={14} aria-hidden="true" /> Transcript segment at 04:12 · synchronized in the reader</p>}
                <p className="landing-demo-note">Illustrative transcript excerpt. Recording tools depend on available microphone and transcription support.</p>
              </article>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

export const sampleLecture = sample;
