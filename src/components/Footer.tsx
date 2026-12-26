import BrandLogo from './BrandLogo';

const Footer = ({ onSignIn }: { onSignIn: () => void }) => (
  <footer className="landing-footer">
    <div className="landing-container">
      <div className="landing-footer-main">
        <div className="landing-footer-brand">
          <BrandLogo />
          <p>A world of knowledge awaits. Bring your lecture, keep the evidence close and return to what needs practice.</p>
        </div>
        <nav aria-label="Footer navigation" className="landing-footer-columns">
          <div>
            <h2>Explore</h2>
            <a href="#product">Product</a>
            <a href="#why-it-works">How it works</a>
            <a href="#tools">Study tools</a>
          </div>
          <div>
            <h2>Students</h2>
            <a href="#students">For students</a>
            <a href="#review">Review and recall</a>
            <a href="#faq">Questions</a>
          </div>
          <div>
            <h2>Account &amp; support</h2>
            <button type="button" className="landing-footer-link" onClick={onSignIn}>Sign in</button>
            <a href="https://github.com/Ronak-IIITD/acadria_AI/issues">Support</a>
            <a href="https://github.com/Ronak-IIITD/acadria_AI">Source on GitHub</a>
          </div>
        </nav>
      </div>
      <div className="landing-footer-bottom">
        <p>© {new Date().getFullYear()} Acadira AI · Educational exploration, not clinical advice.</p>
        <p>Your sources. Your pace. Your curiosity.</p>
      </div>
    </div>
  </footer>
);

export default Footer;
