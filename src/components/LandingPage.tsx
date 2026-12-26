import { useRef, type FC } from 'react';
import { ArrowRight, BookOpen, Check, FileText, Play } from 'lucide-react';
import Footer from './Footer';
import LandingHeader from './LandingHeader';
import useLandingMotion from './useLandingMotion';
import useHeroGlassAlignment from './liquid-glass/useHeroGlassAlignment';
import { GlassButton, GlassFilterDefs, GlassLink } from './liquid-glass/Glass';
import FieldCat from './landing/FieldCat';
import { ActiveRecallDemo, SampleWorkspace, StudySequence, StudyToolsDemo } from './landing/LandingDemos';
import '../styles/landing.css';

interface LandingPageProps {
  onGetStarted: () => void;
}

const faqs = [
  ['What can I bring to Acadira?', 'Upload PDFs, TXT, DOCX, Markdown, RTF, PPTX, PNG or JPG files. Scanned pages and images use local OCR, so check names, equations and figures against the original. Supported recording and transcription tools depend on your browser microphone and the service being available.'],
  ['How do citations work?', 'Answers are grounded in the sources you select for the session. A citation opens the passage, page or timestamp it used. If the selected material does not support an answer, the tutor should say so rather than fill the gap. When an answer uses general knowledge outside your sources, it is labelled separately.'],
  ['Where is my material stored?', 'Uploaded documents are stored privately under your signed-in account. Study spaces, reading history and bookmarks stay in this browser, and generated library items stay on the server until you delete them.'],
  ['How do I remove a source?', 'Delete uploaded documents from your library. Removed material is excluded from later retrieval and citations. Saved notes, quizzes or other generated items can still contain excerpts you saved earlier; delete those separately in Study Studio.'],
  ['Are there usage limits?', 'Yes. Generation and tutoring are rate-limited to keep free inference usable. If you reach a limit or the free provider is unavailable, Acadira tells you what happened and when you can try again instead of switching to a paid model.'],
] as const;

const LandingPage: FC<LandingPageProps> = ({ onGetStarted }) => {
  const root = useRef<HTMLDivElement>(null);
  useLandingMotion(root);
  useHeroGlassAlignment(root);

  return (
    <div className="landing-page" ref={root}>
      <GlassFilterDefs />
      <a href="#landing-content" className="landing-skip-link">Skip to content</a>
      <LandingHeader onGetStarted={onGetStarted} />
      <main id="landing-content" tabIndex={-1}>
        <section id="home" className="landing-hero" aria-labelledby="landing-title">
          <img
            className="landing-hero-art"
            src="/images/field-home.png"
            width="1472"
            height="824"
            alt=""
            decoding="async"
            fetchPriority="high"
          />
          <div className="landing-hero-copy">
            <h1 id="landing-title">A world of knowledge awaits.</h1>
            <p className="landing-hero-description">
              Bring a lecture or PDF. Ask questions, check the source, and practise what you missed.
            </p>
            <div className="landing-hero-actions">
              <GlassButton tone="forest" hero onClick={onGetStarted} className="landing-hero-primary">
                Start exploring <ArrowRight size={18} aria-hidden="true" />
              </GlassButton>
              <GlassLink tone="clear" hero href="#product" className="landing-hero-secondary">
                See how it works
              </GlassLink>
            </div>
          </div>
          <FieldCat />
        </section>

        <section id="product" className="landing-section landing-workspace-section" aria-labelledby="landing-workspace-title" tabIndex={-1}>
          <div className="landing-container">
            <div className="landing-section-heading" data-landing-reveal>
              <div>
                <span className="landing-kicker">Meet the workspace</span>
                <h2 id="landing-workspace-title">Start with the question you actually have.</h2>
              </div>
              <p>Choose what informs the conversation, ask in your own words and open the exact sentence behind an answer. Try the sample lecture here; your own workspace starts private.</p>
            </div>
            <div data-landing-reveal>
              <SampleWorkspace />
            </div>
          </div>
        </section>

        <section id="why-it-works" className="landing-section landing-method-section" aria-labelledby="landing-method-title" tabIndex={-1}>
          <div className="landing-container">
            <div className="landing-section-heading" data-landing-reveal>
              <div>
                <span className="landing-kicker">How it works</span>
                <h2 id="landing-method-title">Select it. Save it. Recall it.</h2>
              </div>
              <p>Follow one idea through the same computer networks lecture. Select the sentence, keep a short cited note, then check whether the explanation stayed with you.</p>
            </div>
            <StudySequence />
          </div>
        </section>

        <ActiveRecallDemo />

        <div id="tools" tabIndex={-1}>
          <div id="features" tabIndex={-1}><StudyToolsDemo /></div>
        </div>

        <section id="students" className="landing-section landing-students" aria-labelledby="landing-students-title" tabIndex={-1}>
          <div id="about" className="landing-container" tabIndex={-1}>
            <div className="landing-section-heading" data-landing-reveal>
              <div>
                <span className="landing-kicker">For students</span>
                <h2 id="landing-students-title">Built for a real week of study.</h2>
              </div>
              <p>Not every subject needs the same approach. Keep the source in view and move between catching up, preparing and comparing without starting over.</p>
            </div>
            <div className="landing-stories" data-landing-reveal>
              <article>
                <span className="landing-story-icon"><Play size={18} aria-hidden="true" /></span>
                <h3>Catching up after a missed lecture</h3>
                <p>Upload the slides or recording notes, ask where the argument turned and jump back to the exact slide or timestamp before moving on.</p>
                <a href="#product">Try the workspace sample <ArrowRight size={15} aria-hidden="true" /></a>
              </article>
              <article>
                <span className="landing-story-icon"><BookOpen size={18} aria-hidden="true" /></span>
                <h3>Preparing for an exam</h3>
                <p>Write down the explanation in your own words, answer questions without notes nearby and let missed ideas come back for another attempt.</p>
                <a href="#review">See how a missed answer returns <ArrowRight size={15} aria-hidden="true" /></a>
              </article>
              <article>
                <span className="landing-story-icon"><FileText size={18} aria-hidden="true" /></span>
                <h3>Comparing two readings</h3>
                <p>Select several sources for one question, check where they agree and open each cited passage when the difference matters.</p>
                <a href="#tools">See study tools on one source <ArrowRight size={15} aria-hidden="true" /></a>
              </article>
            </div>
          </div>
        </section>

        <section id="faq" className="landing-section landing-faq" aria-labelledby="landing-faq-title" tabIndex={-1}>
          <div className="landing-container landing-faq-grid">
            <div data-landing-reveal>
              <span className="landing-kicker">Good to know</span>
              <h2 id="landing-faq-title">Questions, answered plainly.</h2>
              <p className="landing-faq-intro">What works today, what stays private and what happens when a limit or source gets in the way.</p>
              <p className="landing-formats"><Check size={16} aria-hidden="true" /> PDF, TXT, DOCX, MD, RTF, PPTX, PNG and JPG</p>
            </div>
            <div className="landing-faq-list" data-landing-reveal>
              {faqs.map(([question, answer]) => (
                <details key={question}>
                  <summary>{question}</summary>
                  <p>{answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="landing-closing" aria-labelledby="landing-closing-title">
          <div className="landing-container" data-landing-reveal>
            <span className="landing-closing-mark" aria-hidden="true"><BookOpen size={26} /></span>
            <h2 id="landing-closing-title">Stay curious.</h2>
            <p>There is always more to understand. Start with what is in front of you.</p>
            <GlassButton tone="forest" onClick={onGetStarted} className="landing-closing-action">
              Start exploring <ArrowRight size={18} aria-hidden="true" />
            </GlassButton>
          </div>
        </section>
      </main>
      <Footer onSignIn={onGetStarted} />
    </div>
  );
};

export default LandingPage;
