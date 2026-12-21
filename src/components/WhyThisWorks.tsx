import { BookOpen, Check, FileText, Layers, MessageSquareText } from 'lucide-react';

const steps = [
  { title: 'Add your material', description: 'Upload a document, then select the sources you want to work with. Start with your own notes, a paper or a presentation.' },
  { title: 'Explore it with AI', description: 'Ask a question. Unpack an unfamiliar idea, request a summary or follow the conversation back to your material.' },
  { title: 'Review and practice', description: 'Generate flashcards or a quiz from your sources. Recall, check your understanding and return to what needs more attention.' },
];

const WhyThisWorks = () => (
  <section id="why-it-works" className="landing-method" aria-labelledby="landing-method-title" tabIndex={-1}>
    <div className="landing-container landing-section">
      <div className="landing-section-heading" data-landing-reveal>
        <h2 id="landing-method-title">From source<br />to understanding.</h2>
        <p>No perfect starting point required. Bring something you want to understand, and begin with a question.</p>
      </div>
      <div className="landing-story" data-landing-story>
        <figure className="landing-story-board" aria-labelledby="landing-story-caption">
          <div className="landing-story-source">
            <FileText size={21} aria-hidden="true" />
            <span>Cell transport.pdf<small>Biology · Chapter 3</small></span>
            <Check size={17} aria-hidden="true" /><span className="sr-only">Selected source</span>
          </div>
          <div className="landing-story-panels">
            <div className="landing-story-panel" data-story-panel>
              <div className="landing-story-label"><BookOpen size={17} aria-hidden="true" /> 1 · Your material</div>
              <blockquote>“Osmosis is the movement of water across a selectively permeable membrane, from a region of lower solute concentration to higher solute concentration.”</blockquote>
              <p className="landing-story-context">Biology · Cell transport · Page 12</p>
            </div>
            <div className="landing-story-panel" data-story-panel>
              <div className="landing-story-label"><MessageSquareText size={17} aria-hidden="true" /> 2 · A clearer explanation</div>
              <p className="landing-story-question">So, what does osmosis actually mean?</p>
              <p>Think of water moving toward the side with more dissolved particles, through a membrane that lets water pass.</p>
              <p className="landing-story-context">Source used: Biology · Cell transport</p>
            </div>
            <div className="landing-story-panel" data-story-panel>
              <div className="landing-story-label"><Layers size={17} aria-hidden="true" /> 3 · A moment to recall</div>
              <p className="landing-story-recall">What moves across the membrane in osmosis?</p>
              <p className="landing-story-answer">Water.</p>
              <p className="landing-story-context">Illustrative flashcard · question & answer</p>
            </div>
          </div>
          <div className="landing-story-track" aria-hidden="true"><span data-story-progress /></div>
          <figcaption id="landing-story-caption">One source, a question, a little more understanding.<br />Illustrative learning sequence</figcaption>
        </figure>
        <ol className="landing-steps">
          {steps.map(({ title, description }, index) => (
            <li key={title} data-story-step>
              <span className="landing-step-number" aria-hidden="true">{index + 1}</span>
              <h3>{title}</h3>
              <p>{description}</p>
            </li>
          ))}
        </ol>
      </div>
      <div className="landing-input-types">
        <span>Bring your material</span>
        <p>PDF, TXT, DOCX, MD, RTF, PPTX, PNG and JPG</p>
        <small>Scanned pages and images use local OCR; verify accuracy against the original.</small>
      </div>
    </div>
  </section>
);

export default WhyThisWorks;
