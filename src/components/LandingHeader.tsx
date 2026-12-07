import { useState, useEffect, useRef, type FC } from 'react';
import { Menu, X } from 'lucide-react';
import BrandLogo from './BrandLogo';
import ThemeToggle from './ThemeToggle';

interface LandingHeaderProps {
  onGetStarted: () => void;
}

const navLinks = [
  { id: 'product', label: 'Product' },
  { id: 'why-it-works', label: 'How it works' },
  { id: 'about', label: 'For you' },
];

const LandingHeader: FC<LandingHeaderProps> = ({ onGetStarted }) => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState('home');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const homeLink = useRef<HTMLAnchorElement>(null);
  const mobileMenu = useRef<HTMLElement>(null);
  const closeMenu = () => {
    setMenuOpen(false);
    menuButton.current?.focus();
  };

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 32);
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActiveSection(entry.target.id);
        });
      },
      { rootMargin: '-100px 0px -45% 0px', threshold: 0.1 },
    );
    document.querySelectorAll('.landing-page section[id], .landing-proof[id]').forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    mobileMenu.current?.querySelector('a')?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMenu();
      }
      if (event.key === 'Tab') {
        const links = mobileMenu.current?.querySelectorAll('a');
        const first = links?.[0];
        const last = links?.[links.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          menuButton.current?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          menuButton.current?.focus();
        } else if (document.activeElement === menuButton.current) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    };
    const handleResize = () => {
      if (window.innerWidth > 1000) {
        setMenuOpen(false);
        homeLink.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [menuOpen]);

  return (
    <header className={`landing-header marketing-glass${isScrolled ? ' is-scrolled' : ''}`}>
      <a ref={homeLink} href="#home" className="landing-brand" onClick={() => setMenuOpen(false)} aria-label="Acadira AI home">
        <BrandLogo />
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
        <button onClick={() => { setMenuOpen(false); onGetStarted(); }} className="landing-cta">Start exploring</button>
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
        <nav ref={mobileMenu} id="landing-mobile-menu" className="landing-mobile-menu" aria-label="Mobile navigation">
          {navLinks.map((link) => (
            <a
              key={link.id}
              href={`#${link.id}`}
              aria-current={activeSection === link.id ? 'location' : undefined}
              onClick={closeMenu}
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
