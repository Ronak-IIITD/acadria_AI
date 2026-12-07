const steps = [
  { title: 'Add your material', description: 'Upload a document, then select the sources you want to work with. Start with your own notes, a paper or a presentation.' },
  { title: 'Explore it with AI', description: 'Ask a question. Unpack an unfamiliar idea, request a summary or follow the conversation back to your material.' },
  { title: 'Review and practice', description: 'Generate flashcards or a quiz from your sources. Recall, check your understanding and return to what needs more attention.' },
];

const WhyThisWorks = () => (
  <section id="why-it-works" className="landing-method" aria-labelledby="landing-method-title" tabIndex={-1}>
    <div className="landing-container landing-section">
      <div className="landing-section-heading">
        <h2 id="landing-method-title">From source<br />to understanding.</h2>
        <p>No perfect starting point required. Bring something you want to understand, and begin with a question.</p>
      </div>
      <ol className="landing-steps">
        {steps.map(({ title, description }, index) => (
          <li key={title}>
            <span className="landing-step-number" aria-hidden="true">{index + 1}</span>
            <h3>{title}</h3>
            <p>{description}</p>
          </li>
        ))}
      </ol>
      <div className="landing-input-types">
        <span>Bring your material</span>
        <p>PDF, TXT, DOCX, MD, RTF and PPTX</p>
        <small>Text-based files. Image-only PDFs need text extraction before upload.</small>
      </div>
    </div>
  </section>
);

export default WhyThisWorks;
