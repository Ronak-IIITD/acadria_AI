import type { FC } from 'react';
import { MessageSquareText, Layers, Files, ArrowRight } from 'lucide-react';

const features = [
  {
    icon: MessageSquareText,
    title: 'Make the difficult parts click.',
    description: 'Ask questions about your selected sources. Get explanations with references you can return to in your material.',
    detail: 'Chat with your sources',
  },
  {
    icon: Layers,
    title: 'Turn reading into practice.',
    description: 'Create flashcards, quizzes, and summaries from what you are studying. Spend less time setting up and more time learning.',
    detail: 'Flashcards, quizzes & summaries',
  },
  {
    icon: Files,
    title: 'Give scattered notes a home.',
    description: 'Bring together PDFs, documents, text files, and presentations. Choose the sources you want to use for each conversation.',
    detail: 'Your material, together',
  },
];

const Features: FC = () => (
  <section id="features" className="landing-section landing-container" aria-labelledby="landing-features-title">
    <div className="landing-section-heading">
      <h2 id="landing-features-title">One space.<br />A clearer way to study.</h2>
      <p>From the first question to your next revision, keep your learning connected to the material that matters to you.</p>
    </div>
    <div className="landing-feature-list">
      {features.map(({ icon: Icon, title, description, detail }) => (
        <article key={title} className="landing-feature-row">
          <div className="landing-feature-detail"><Icon size={22} aria-hidden="true" /><span>{detail}</span></div>
          <div><h3>{title}</h3><p>{description}</p></div>
          <ArrowRight className="landing-feature-arrow" size={24} aria-hidden="true" />
        </article>
      ))}
    </div>
  </section>
);

export default Features;
