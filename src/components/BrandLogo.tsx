import AIBookIcon from './icons/AIBookIcon';

const BrandLogo = () => (
  <span className="brand-logo">
    <img className="brand-logo-wordmark brand-logo-wordmark-day" src="/brand/acadira-glass-logo.svg" width="622" height="170" alt="" />
    <img className="brand-logo-wordmark brand-logo-wordmark-night" src="/brand/acadira-glass-logo-night.svg" width="622" height="170" alt="" />
    <AIBookIcon className="brand-logo-symbol" title="" />
    <span className="sr-only">Acadira AI</span>
  </span>
);

export default BrandLogo;
