import type { FC } from 'react';

const testimonialsData = [
  {
    quote: 'Turned my 200-page lecture notes into flashcards in under 5 minutes. Revision before finals was actually manageable for the first time.',
    name: 'Priya Sharma',
    title: 'Computer Science, IIT Delhi',
    initials: 'PS',
  },
  {
    quote: 'Asked 50+ questions from my uploaded PDFs while studying for CA exams. Every answer cited the exact page. No more hunting through notes.',
    name: 'Arjun Mehta',
    title: 'Commerce Student, University of Delhi',
    initials: 'AM',
  },
  {
    quote: 'Generated practice quizzes from my organic chemistry notes. Scored 15% higher after using this for two weeks. Retention is actually sticking now.',
    name: 'Sneha Reddy',
    title: 'Medical Student, AIIMS',
    initials: 'SR',
  },
];

const Testimonials: FC = () => (
  <section id="testimonials" className="landing-section landing-container" aria-labelledby="landing-reviews-title">
    <div className="landing-section-heading">
      <h2 id="landing-reviews-title">Different subjects.<br />A shared sense of clarity.</h2>
      <p>How learners are making room for more focused study.</p>
    </div>
    <div className="landing-quotes">
      {testimonialsData.map(({ quote, name, title, initials }) => (
        <figure key={name} className="landing-quote">
          <blockquote><p>“{quote}”</p></blockquote>
          <figcaption>
            <span className="landing-avatar" aria-hidden="true">{initials}</span>
            <span><strong>{name}</strong><span className="landing-quote-role">{title}</span></span>
          </figcaption>
        </figure>
      ))}
    </div>
  </section>
);

export default Testimonials;
