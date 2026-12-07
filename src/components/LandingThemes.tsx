import { BookOpen, FileText, Moon, Sun } from 'lucide-react';

const LandingThemes = () => (
  <section className="landing-section landing-theme-section" aria-labelledby="landing-themes-title">
    <div className="landing-container">
      <div className="landing-section-heading" data-landing-reveal>
        <h2 id="landing-themes-title">A workspace worth<br />returning to</h2>
        <p>Clear surfaces. Your material within reach. Choose Glacier Day or Glacier Night with the theme control above. The space changes its light, not the way you work.</p>
      </div>
      <div className="landing-theme-pair" data-landing-reveal>
        {(['day', 'night'] as const).map((theme) => (
          <figure key={theme} className={`landing-theme-sample is-${theme}`} aria-label={`Glacier ${theme === 'day' ? 'Day' : 'Night'} · illustrative reading view`}>
            <div className="landing-theme-chrome">{theme === 'day' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}<span>Glacier {theme === 'day' ? 'Day' : 'Night'}</span><span>Illustrative preview</span></div>
            <div className="landing-theme-reading">
              <div className="landing-theme-source"><FileText size={15} aria-hidden="true" /> Urban ecology.pdf</div>
              <p className="landing-theme-question">What makes a city an ecosystem?</p>
              <div className="landing-theme-answer"><BookOpen size={21} aria-hidden="true" /><p>Look beyond the buildings. Plants, animals and people interact with water, soil and air. Those relationships make the city a living system.</p></div>
              <p className="landing-theme-context">Source used: Urban ecology</p>
            </div>
          </figure>
        ))}
      </div>
    </div>
  </section>
);

export default LandingThemes;
