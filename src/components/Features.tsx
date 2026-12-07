import { Check, FileText, Layers, Search } from 'lucide-react';

const Features = () => (
  <section id="features" className="landing-section landing-container" aria-labelledby="landing-features-title" tabIndex={-1}>
    <div className="landing-section-heading" data-landing-reveal>
      <h2 id="landing-features-title">Bring what you know.<br />Discover what you don’t.</h2>
      <p>A useful question can open up a whole subject. Keep your material close, follow an idea further, and give yourself room to understand.</p>
    </div>
    <div className="landing-benefits">
      <article className="landing-benefit" data-landing-reveal>
        <div className="landing-benefit-copy">
          <h3>Understand your sources</h3>
          <p>Ask questions about the material you select. Work through a difficult passage, compare ideas and return to the original document for context.</p>
        </div>
        <figure className="landing-detail-figure">
          <div className="landing-detail-source"><FileText size={17} aria-hidden="true" /> Urban ecology.pdf <span>Selected source</span></div>
          <p className="landing-detail-question">Why does biodiversity matter in a city?</p>
          <p>Different species play different roles: pollinating plants, breaking down waste and supporting food webs. A city is an ecosystem, too.</p>
          <figcaption>Illustrative explanation · source badges identify supplied material, not verified claims.</figcaption>
        </figure>
      </article>
      <article className="landing-benefit" data-landing-reveal>
        <div className="landing-benefit-copy">
          <h3>Make knowledge stick</h3>
          <p>Turn your selected material into flashcards and quizzes. Try recalling an idea in your own words, then revisit the parts that need another look.</p>
        </div>
        <figure className="landing-detail-figure">
          <div className="landing-detail-source"><Layers size={17} aria-hidden="true" /> Flashcards <span>Sample question & answer</span></div>
          <p className="landing-flashcard-question">What is an ecosystem?</p>
          <p>A community of organisms and the physical environment they interact with.</p>
          <figcaption>Illustrative practice card · generated from selected material.</figcaption>
        </figure>
      </article>
      <article className="landing-benefit" data-landing-reveal>
        <div className="landing-benefit-copy">
          <h3>Keep learning connected</h3>
          <p>Keep documents in one library. Search for a source, open it alongside your conversation and choose what informs your next question.</p>
        </div>
        <figure className="landing-detail-figure landing-library-example">
          <div className="landing-detail-source"><Search size={17} aria-hidden="true" /> Your source library <span>Illustrative example</span></div>
          <div className="landing-library-file"><FileText size={19} aria-hidden="true" /><span>Urban ecology.pdf<small>PDF document</small></span><Check size={17} aria-label="Selected" /></div>
          <div className="landing-library-file"><FileText size={19} aria-hidden="true" /><span>Field observations.md<small>Markdown document</small></span><Check size={17} aria-label="Selected" /></div>
          <figcaption>Choose which sources to include in your session.</figcaption>
        </figure>
      </article>
    </div>
  </section>
);

export default Features;
