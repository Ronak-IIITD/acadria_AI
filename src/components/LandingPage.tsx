import type { FC } from 'react';
import { ArrowRight, FileText, Quote, Check, Layers, MessageSquareText, PanelLeft, Upload, BookOpen } from 'lucide-react';
import Features from './Features';
import Footer from './Footer';
import Testimonials from './Testimonials';
import About from './About';
import WhyThisWorks from './WhyThisWorks';
import LandingHeader from './LandingHeader';
import AIBookIcon from './icons/AIBookIcon';

interface LandingPageProps {
  onGetStarted: () => void;
  onAdminLogin: () => void;
}

const LandingPage: FC<LandingPageProps> = ({ onGetStarted, onAdminLogin }) => (
  <div className="landing-page">
    <a href="#landing-content" className="landing-skip-link">Skip to content</a>
    <LandingHeader onGetStarted={onGetStarted} />
    <main id="landing-content">
      <section id="home" className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-hero-copy">
          <h1 id="landing-title">Study your notes.{' '}<br />Understand them.</h1>
          <p className="landing-hero-description">
            Bring your notes. Ask your questions. Turn your own study material into clear explanations,
            flashcards, and quizzes — all in one focused space.
          </p>
          <div className="landing-hero-actions">
            <button onClick={onGetStarted} className="landing-cta">Get started <ArrowRight size={18} aria-hidden="true" /></button>
            <a href="#why-it-works" className="landing-glass-action liquid-glass">See how it works <ArrowRight size={18} aria-hidden="true" /></a>
          </div>
          <p className="landing-hero-note"><Check size={15} aria-hidden="true" /> Your material. Your pace. Your way to learn.</p>
        </div>
        <figure className="landing-proof liquid-glass" aria-labelledby="landing-proof-caption">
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
              <div className="landing-preview-tabs"><span className="is-active"><MessageSquareText size={16} aria-hidden="true" /> Chat</span><span><Layers size={16} aria-hidden="true" /> Flashcards</span><span><Check size={16} aria-hidden="true" /> Quizzes</span></div>
              <div className="landing-preview-conversation">
                <div className="landing-proof-question">So, what does osmosis actually mean?</div>
                <div className="landing-proof-answer">
                  <div className="landing-proof-label"><span className="landing-preview-avatar"><BookOpen size={17} aria-hidden="true" /></span> A clearer explanation</div>
                  <p>Think of water moving toward the side with more dissolved particles, through a membrane that lets water pass.</p>
                  <div className="landing-proof-citation"><Quote size={14} aria-hidden="true" /> Source used: Biology · Cell transport</div>
                </div>
                <div className="landing-preview-prompt"><span>Ask about your sources</span><ArrowRight size={18} aria-hidden="true" /></div>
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
      <Testimonials />
      <About />
    </main>
    <Footer onAdminLogin={onAdminLogin} />
  </div>
);

export default LandingPage;
