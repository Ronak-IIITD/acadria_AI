import { useState, useEffect, useRef, type FC } from 'react';
import { Menu, X } from 'lucide-react';
import AIBookIcon from './icons/AIBookIcon';
import ThemeToggle from './ThemeToggle';

interface LandingHeaderProps {
  onGetStarted: () => void;
}

const navLinks = [
  { id: 'home', label: 'Home' },
  { id: 'features', label: 'Features' },
  { id: 'why-it-works', label: 'Why it works' },
  { id: 'testimonials', label: 'Reviews' },
  { id: 'about', label: 'About' },
];

const LandingHeader: FC<LandingHeaderProps> = ({ onGetStarted }) => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState('home');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 32);
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActiveSection(entry.target.id);
        });
      },
      { rootMargin: '-100px 0px -45% 0px', threshold: 0.1 },
    );
    document.querySelectorAll('.landing-page section[id]').forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen]);

  return (
    <header className={`landing-header landing-glass liquid-glass${isScrolled ? ' is-scrolled' : ''}`}>
      <a href="#home" className="landing-brand" onClick={() => setMenuOpen(false)} aria-label="Acadira AI home">
        <span className="landing-brand-icon"><AIBookIcon className="h-5 w-5" /></span>
        <span>Acadira AI</span>
      </a>
      <nav className="landing-desktop-nav" aria-label="Main navigation">
        {navLinks.map((link) => (
          <a key={link.id} href={`#${link.id}`} aria-current={activeSection === link.id ? 'location' : undefined}>
            {link.label}
          </a>
        ))}
      </nav>
      <div className="landing-header-actions">
        <ThemeToggle />
        <button onClick={onGetStarted} className="landing-cta">Get started</button>
        <button
          ref={menuButton}
          className="landing-menu-toggle"
          aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
          aria-expanded={menuOpen}
          aria-controls="landing-mobile-menu"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
        </button>
      </div>
      {menuOpen && (
        <nav id="landing-mobile-menu" className="landing-mobile-menu landing-glass liquid-glass" aria-label="Mobile navigation">
          {navLinks.map((link) => (
            <a
              key={link.id}
              href={`#${link.id}`}
              aria-current={activeSection === link.id ? 'location' : undefined}
              onClick={() => setMenuOpen(false)}
            >
              {link.label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
};

export default LandingHeader;
