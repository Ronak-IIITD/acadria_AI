import { useRef, type FC } from 'react';
import { ArrowRight, FileText, Quote, Check, Layers, MessageSquareText, PanelLeft, Upload, BookOpen } from 'lucide-react';
import Features from './Features';
import Footer from './Footer';
import About from './About';
import WhyThisWorks from './WhyThisWorks';
import LandingHeader from './LandingHeader';
import AIBookIcon from './icons/AIBookIcon';
import LandingThemes from './LandingThemes';
import useLandingMotion from './useLandingMotion';
import '../styles/landing.css';

interface LandingPageProps {
  onGetStarted: () => void;
  onAdminLogin: () => void;
}

const LandingPage: FC<LandingPageProps> = ({ onGetStarted, onAdminLogin }) => {
  const root = useRef<HTMLDivElement>(null);
  useLandingMotion(root);
  return (
  <div className="landing-page" ref={root}>
    <a href="#landing-content" className="landing-skip-link">Skip to content</a>
    <LandingHeader onGetStarted={onGetStarted} />
    <main id="landing-content" tabIndex={-1}>
      <section id="home" className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-art" aria-hidden="true">
          <picture>
            <source media="(max-width: 600px)" srcSet="/images/water-lilies-mobile.webp 640w, /images/water-lilies-960.webp 960w" sizes="100vw" />
            <img src="/images/water-lilies-1440.webp" srcSet="/images/water-lilies-960.webp 960w, /images/water-lilies-1440.webp 1440w, /images/water-lilies-2048.webp 2048w" sizes="100vw" width="2048" height="1152" alt="" fetchPriority="high" />
          </picture>
        </div>
        <div className="landing-hero-copy">
          <h1 id="landing-title">For the endlessly{' '}<br /><em>curious.</em></h1>
          <p className="landing-hero-description">
            Bring your notes, documents and ideas together. Explore your sources, ask better questions and turn knowledge into understanding.
          </p>
          <div className="landing-hero-actions">
            <button onClick={onGetStarted} className="landing-cta">Start exploring <ArrowRight size={18} aria-hidden="true" /></button>
            <a href="#product" className="landing-glass-action marketing-glass">See how it works</a>
          </div>
          <p className="landing-hero-note">Your sources. Your pace. Your curiosity.</p>
        </div>
        <figure id="product" className="landing-proof" aria-labelledby="landing-proof-caption" tabIndex={-1}>
          <div className="landing-preview-chrome">
            <div className="landing-window-dots" aria-hidden="true"><i /><i /><i /></div>
            <span><AIBookIcon className="h-7 w-7" title="" /> Acadira AI <span className="landing-preview-divider">/</span> Study workspace</span>
            <span className="landing-preview-example">Illustrative preview</span>
          </div>
          <div className="landing-preview-workspace">
            <aside className="landing-preview-sources" aria-label="Example study sources">
              <div className="landing-preview-section-title"><span>Your sources</span><PanelLeft size={16} aria-hidden="true" /></div>
              <div className="landing-preview-upload"><Upload size={17} aria-hidden="true" /><span>Your study material, together</span></div>
              <div className="landing-preview-file"><FileText size={20} aria-hidden="true" /><div><strong>Cell transport.pdf</strong><span>Biology · Chapter 3</span></div><Check size={15} aria-hidden="true" /></div>
              <p><span className="landing-status-dot" /> 1 source selected</p>
              <div className="landing-preview-source-note"><BookOpen size={18} aria-hidden="true" /><span>Start with your notes.<br />Make room for understanding.</span></div>
            </aside>
            <div className="landing-preview-reading">
              <div className="landing-preview-tools"><span className="sr-only">Learning tools</span><span><MessageSquareText size={16} aria-hidden="true" /> Chat</span><span><Layers size={16} aria-hidden="true" /> Flashcards</span><span><Check size={16} aria-hidden="true" /> Quizzes</span></div>
              <div className="landing-preview-conversation">
                <div className="landing-proof-question">So, what does osmosis actually mean?</div>
                <div className="landing-proof-answer">
                  <div className="landing-proof-label"><span className="landing-preview-avatar"><BookOpen size={17} aria-hidden="true" /></span> A clearer explanation</div>
                  <p>Think of water moving toward the side with more dissolved particles, through a membrane that lets water pass.</p>
                  <div className="landing-proof-citation"><Quote size={14} aria-hidden="true" /> Source used: Biology · Cell transport</div>
                </div>
                <p className="landing-preview-status">Your selected sources give the conversation context.</p>
              </div>
            </div>
            <aside className="landing-proof-source">
              <div className="landing-proof-label"><FileText size={16} aria-hidden="true" /> Your source <span>PDF</span></div>
              <h2>Biology · Cell transport</h2>
              <p>“Osmosis is the movement of water across a selectively permeable membrane, from a region of lower solute concentration to higher solute concentration.”</p>
              <span className="landing-source-page">Chapter 3 · Page 12</span>
            </aside>
          </div>
          <figcaption id="landing-proof-caption">Illustrative example · from source to understanding</figcaption>
        </figure>
      </section>
      <Features />
      <WhyThisWorks />
      <About />
      <LandingThemes />
      <section className="landing-closing" aria-labelledby="landing-closing-title">
        <div className="landing-container" data-landing-reveal>
          <h2 id="landing-closing-title">Make room for curiosity.</h2>
          <p>There’s always more to understand.<br />Start with what interests you.</p>
          <button onClick={onGetStarted} className="landing-cta">Start exploring <ArrowRight size={18} aria-hidden="true" /></button>
        </div>
      </section>
    </main>
    <Footer onAdminLogin={onAdminLogin} />
  </div>
  );
};

export default LandingPage;
