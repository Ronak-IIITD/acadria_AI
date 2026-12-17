import BrandLogo from './BrandLogo';

const Footer = () => (
  <footer className="landing-footer">
    <div className="landing-container">
      <div className="landing-footer-main">
        <div><BrandLogo /><p>For the endlessly curious.</p></div>
        <nav aria-label="Footer navigation">
          <a href="#product">Product</a>
          <a href="#why-it-works">How it works</a>
          <a href="#about">For you</a>
          <a href="https://github.com/Ronak-IIITD/acadria_AI/issues">Support</a>
        </nav>
      </div>
      <div className="landing-footer-bottom">
        <p>© {new Date().getFullYear()} Acadira AI</p>
      </div>
    </div>
  </footer>
);

export default Footer;
