import type { FC } from 'react';
import { Upload, MessageSquareText, ListChecks } from 'lucide-react';

const steps = [
  { icon: Upload, title: 'Bring your material', description: 'Upload the notes, documents, or presentations you want to understand. Select your sources to keep the session focused.' },
  { icon: MessageSquareText, title: 'Work through your questions', description: 'Ask for an explanation, explore a tricky concept, and follow references back to your original material.' },
  { icon: ListChecks, title: 'Put your knowledge to work', description: 'Generate a quiz or flashcards. Try recalling an answer before checking it, then revisit the ideas that need more practice.' },
];

const WhyThisWorks: FC = () => (
  <section id="why-it-works" className="landing-method" aria-labelledby="landing-method-title">
    <div className="landing-container landing-section">
      <div className="landing-section-heading">
        <h2 id="landing-method-title">Read it. Question it.<br />Make it yours.</h2>
        <p>Understanding takes more than another read-through. Move from collecting information to actively working with it.</p>
      </div>
      <ol className="landing-steps">
        {steps.map(({ icon: Icon, title, description }, index) => (
          <li key={title}>
            <div className="landing-step-marker"><span>{index + 1}</span><Icon size={24} aria-hidden="true" /></div>
            <h3>{title}</h3>
            <p>{description}</p>
          </li>
        ))}
      </ol>
    </div>
  </section>
);

export default WhyThisWorks;
