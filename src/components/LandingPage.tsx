import type { FC } from 'react';
import { ArrowRight, FileText, Quote, Check } from 'lucide-react';
import Features from './Features';
import Footer from './Footer';
import Testimonials from './Testimonials';
import About from './About';
import WhyThisWorks from './WhyThisWorks';
import LandingHeader from './LandingHeader';

interface LandingPageProps {
  onGetStarted: () => void;
  onAdminLogin: () => void;
}

const LandingPage: FC<LandingPageProps> = ({ onGetStarted, onAdminLogin }) => (
  <div className="landing-page">
    <a href="#landing-content" className="landing-skip-link">Skip to content</a>
    <LandingHeader onGetStarted={onGetStarted} />
    <main id="landing-content">
      <section id="home" className="landing-hero landing-container" aria-labelledby="landing-title">
        <div className="landing-hero-copy">
          <h1 id="landing-title">Study your notes.{' '}<br />Understand them.</h1>
          <p className="landing-hero-description">
            Bring your notes. Ask your questions. Turn your own study material into clear explanations,
            flashcards, and quizzes — all in one focused space.
          </p>
          <div className="landing-hero-actions">
            <button onClick={onGetStarted} className="landing-cta">Get started <ArrowRight size={18} aria-hidden="true" /></button>
            <a href="#why-it-works" className="landing-glass-action">See how it works <ArrowRight size={18} aria-hidden="true" /></a>
          </div>
          <p className="landing-hero-note"><Check size={16} aria-hidden="true" /> Your material. Your pace. Your way to learn.</p>
        </div>
        <figure className="landing-proof" aria-labelledby="landing-proof-caption">
          <div className="landing-proof-source">
            <div className="landing-proof-label"><FileText size={18} aria-hidden="true" /> Your source <span>PDF</span></div>
            <h2>Biology · Cell transport</h2>
            <p>“Osmosis is the movement of water across a selectively permeable membrane, from a region of lower solute concentration to higher solute concentration.”</p>
            <span className="landing-source-page">Chapter 3 · Page 12</span>
          </div>
          <div className="landing-proof-question">So, what does osmosis actually mean?</div>
          <div className="landing-proof-answer">
            <div className="landing-proof-label"><Check size={18} aria-hidden="true" /> A clearer explanation</div>
            <p>Think of water moving toward the side with more dissolved particles, through a membrane that lets water pass.</p>
            <div className="landing-proof-citation"><Quote size={16} aria-hidden="true" /> Source used: Biology · Cell transport</div>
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
