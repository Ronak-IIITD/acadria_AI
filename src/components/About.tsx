const learners = [
  ['School & university', 'Work through a chapter, bring lecture notes into focus and make practice questions from your course material.'],
  ['Research & discovery', 'Explore a paper’s terminology, ask questions across selected sources and return to the original text for context.'],
  ['Professional learning', 'Get to grips with a technical document, revisit training material or build your understanding of a new field.'],
  ['Medical learning', 'Study educational material, unpack unfamiliar concepts and practice recalling what you have read.'],
  ['Your next fascination', 'Follow an interest without a deadline. Bring your reading, collect your questions and see where they lead.'],
];

const About = () => (
  <section id="about" className="landing-section landing-container landing-audiences" aria-labelledby="landing-about-title" tabIndex={-1}>
    <div data-landing-reveal>
      <h2 id="landing-about-title">Curiosity has<br />no syllabus.</h2>
      <p>For the subjects you have to learn.<br />And the ones you can’t leave alone.</p>
    </div>
    <div>
      <dl className="landing-learner-list">
        {learners.map(([title, description]) => (
          <div key={title}><dt>{title}</dt><dd>{description}</dd></div>
        ))}
      </dl>
      <p className="landing-education-note">Educational exploration, not clinical advice.</p>
    </div>
  </section>
);

export default About;
