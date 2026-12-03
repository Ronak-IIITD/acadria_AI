import type { FC } from 'react';
import { BookOpen, SlidersHorizontal, Focus } from 'lucide-react';

const About: FC = () => (
  <section id="about" className="landing-section landing-container" aria-labelledby="landing-about-title">
    <div className="landing-about">
      <div>
        <h2 id="landing-about-title">Learning is personal.<br />Your study space should be, too.</h2>
        <p>Acadira AI began with a familiar problem: scattered notes, late-night revision, and too much time spent finding the right page.</p>
        <p>We are building a calmer way to turn your material into understanding. Whether you are exploring a new subject or returning to one, start with what you want to learn.</p>
      </div>
      <ul className="landing-values">
        <li><BookOpen size={22} aria-hidden="true" /><span><strong>Your sources at the center</strong><span>Build on the material you choose.</span></span></li>
        <li><SlidersHorizontal size={22} aria-hidden="true" /><span><strong>A pace that fits you</strong><span>Ask, practice, and revisit when you need to.</span></span></li>
        <li><Focus size={22} aria-hidden="true" /><span><strong>Room to focus</strong><span>Keep your notes and study tools together.</span></span></li>
      </ul>
    </div>
  </section>
);

export default About;
