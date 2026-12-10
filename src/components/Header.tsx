import { useState, useEffect, FC } from 'react';
import BrandLogo from './BrandLogo';
import type { User } from '../types';

interface HeaderProps { 
  user: User | null;
  onLogout: () => void;
  onLoginClick: () => void;
  isScrolled: boolean;
}

const Header: FC<HeaderProps> = ({ user, onLogout, onLoginClick, isScrolled }) => {
  const [activeSection, setActiveSection] = useState('home');

  useEffect(() => {
    const sections = document.querySelectorAll('section[id]');
    
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id);
          }
        });
      },
      {
        threshold: 0.3, // Section needs to be 30% visible
        rootMargin: '-100px 0px -50% 0px' // Adjust for header and better detection
      }
    );

    sections.forEach((section) => observer.observe(section));

    return () => {
      observer.disconnect();
    };
  }, []);

  const handleSmoothScroll = (e: React.MouseEvent<HTMLAnchorElement>, targetId: string) => {
    e.preventDefault();
    const element = document.getElementById(targetId);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <header
      className="liquid-glass fixed top-3 left-3 right-3 md:left-1/2 md:-translate-x-1/2 md:right-auto z-50 mx-auto"
      style={{
        width: 'calc(100% - 1.5rem)',
        maxWidth: '900px',
        borderRadius: '24px',
        border: '1px solid var(--color-border-light)',
      }}
    >
      <div className="w-full px-5 py-2.5">
        <div className="flex items-center justify-between w-full">
          {/* Logo Section */}
          <a 
            href="#home" 
            onClick={(e) => handleSmoothScroll(e, 'home')}
            className="flex items-center space-x-3 cursor-pointer group"
          >
            <BrandLogo />
          </a>
          
          {/* Navigation Links */}
          <nav className="hidden md:flex items-center space-x-6">
            <a 
              href="#home" 
              onClick={(e) => handleSmoothScroll(e, 'home')}
              className="relative text-sm font-medium transition-[color,opacity] duration-200 hover:opacity-80"
              style={{ color: activeSection === 'home' ? 'var(--color-accent-primary)' : 'var(--color-text-secondary)' }}
            >
              Home
              {activeSection === 'home' && (
                <div className="absolute -bottom-1 left-0 right-0 h-0.5 rounded-full" 
                     style={{ background: 'var(--color-accent-primary)' }} />
              )}
            </a>
            <a 
              href="#features" 
              onClick={(e) => handleSmoothScroll(e, 'features')}
              className="relative text-sm font-medium transition-[color,opacity] duration-200 hover:opacity-80"
              style={{ color: (activeSection === 'features' || activeSection === 'why-it-works') ? 'var(--color-accent-primary)' : 'var(--color-text-secondary)' }}
            >
              Features
              {(activeSection === 'features' || activeSection === 'why-it-works') && (
                <div className="absolute -bottom-1 left-0 right-0 h-0.5 rounded-full" 
                     style={{ background: 'var(--color-accent-primary)' }} />
              )}
            </a>
            <a 
              href="#about" 
              onClick={(e) => handleSmoothScroll(e, 'about')}
              className="relative text-sm font-medium transition-[color,opacity] duration-200 hover:opacity-80"
              style={{ color: (activeSection === 'about' || activeSection === 'testimonials') ? 'var(--color-accent-primary)' : 'var(--color-text-secondary)' }}
            >
              About
              {(activeSection === 'about' || activeSection === 'testimonials') && (
                <div className="absolute -bottom-1 left-0 right-0 h-0.5 rounded-full" 
                     style={{ background: 'var(--color-accent-primary)' }} />
              )}
            </a>
          </nav>
          
          {/* Right Section - Auth */}
          <div className="flex items-center space-x-2.5">
            {user ? (
              <>
                <span className="hidden sm:block text-xs font-medium" style={{ color: 'var(--color-text-tertiary)' }}>
                  Welcome, {user.name}
                </span>
                <button onClick={onLogout} className="button-secondary text-xs px-3.5 py-1.5 rounded-xl">
                  Logout
                </button>
              </>
            ) : (
              <button 
                onClick={onLoginClick} 
                className="text-sm px-5 py-2.5 rounded-xl font-medium transition-transform duration-200 hover:scale-105 active:scale-95"
                style={{
                  background: 'var(--color-action)',
                  color: 'var(--color-on-action)',
                  boxShadow: 'var(--shadow-xs)',
                }}
              >
                Get Started
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};

export default Header;
