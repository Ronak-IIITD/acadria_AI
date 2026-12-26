import { useEffect, useRef, useState, type FC } from 'react';
import { Menu, X } from 'lucide-react';
import BrandLogo from './BrandLogo';
import ThemeToggle from './ThemeToggle';
import { GlassButton, GlassNav } from './liquid-glass/Glass';

interface LandingHeaderProps {
  onGetStarted: () => void;
}

const navLinks = [
  { id: 'product', label: 'Product' },
  { id: 'why-it-works', label: 'How it works' },
  { id: 'students', label: 'For students' },
];

const LandingHeader: FC<LandingHeaderProps> = ({ onGetStarted }) => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState('product');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const homeLink = useRef<HTMLAnchorElement>(null);
  const mobileMenu = useRef<HTMLElement>(null);

  const closeMenu = (returnFocus = true) => {
    setMenuOpen(false);
    document.body.style.overflow = '';
    if (returnFocus) menuButton.current?.focus();
  };

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 32);
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) setActiveSection(entry.target.id);
      });
    }, { rootMargin: '-120px 0px -55% 0px', threshold: 0.05 });
    navLinks.forEach(({ id }) => {
      const section = document.getElementById(id);
      if (section) observer.observe(section);
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    mobileMenu.current?.querySelector<HTMLElement>('a, button')?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu();
        return;
      }
      if (event.key !== 'Tab' || !mobileMenu.current) return;
      const focusable = [...mobileMenu.current.querySelectorAll<HTMLElement>('a, button')];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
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
    };
    const handleResize = () => {
      if (window.innerWidth > 1000) {
        setMenuOpen(false);
        document.body.style.overflow = previousOverflow;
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
    <GlassNav art className={`landing-header${isScrolled ? ' is-scrolled' : ''}`}>
      <a ref={homeLink} href="#home" className="landing-brand" onClick={() => closeMenu(false)} aria-label="Acadira AI home">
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
        <ThemeToggle className="glass-control glass-icon glass-clear landing-theme" />
        <button type="button" className="landing-signin" onClick={() => { closeMenu(false); onGetStarted(); }}>Sign in</button>
        <GlassButton hero tone="forest" compact className="landing-nav-cta" onClick={() => { closeMenu(false); onGetStarted(); }}>
          Start exploring
        </GlassButton>
        <button
          ref={menuButton}
          type="button"
          className="landing-menu-toggle glass-control glass-icon glass-clear"
          aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
          aria-expanded={menuOpen}
          aria-controls="landing-mobile-menu"
          onClick={() => setMenuOpen(open => !open)}
        >
          {menuOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
        </button>
      </div>
      {menuOpen && (
        <nav ref={mobileMenu} id="landing-mobile-menu" className="landing-mobile-menu" aria-label="Mobile navigation">
          {navLinks.map((link) => (
            <a key={link.id} href={`#${link.id}`} onClick={() => closeMenu()}>{link.label}</a>
          ))}
          <button type="button" className="landing-mobile-signin" onClick={() => { closeMenu(false); onGetStarted(); }}>Sign in</button>
          <GlassButton tone="forest" onClick={() => { closeMenu(false); onGetStarted(); }}>Start exploring</GlassButton>
          <button type="button" className="landing-mobile-close" onClick={() => closeMenu()}>Close menu</button>
        </nav>
      )}
    </GlassNav>
  );
};

export default LandingHeader;
