import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within, fireEvent, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LandingPage from '../LandingPage';
import { ThemeProvider } from '../../contexts/ThemeContext';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.classList.remove('light', 'dark');
});

describe('Glacier landing', () => {
  it('keeps the logo home link named without duplicate image labels', () => {
    render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    const home = screen.getByRole('link', { name: 'Acadira AI home' });
    expect(home).toHaveAttribute('href', '#home');
    expect(home.querySelector('.brand-logo-wordmark')).toHaveAttribute('src', '/brand/acadira-glass-logo.svg');
    expect(within(home).queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows an explicitly illustrative workspace with sources, chat, and practice', () => {
    render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    const preview = screen.getByRole('figure', { name: 'Illustrative example · from source to understanding' });
    expect(within(preview).getByText('Illustrative preview')).toBeInTheDocument();
    expect(within(preview).getByText('Your sources')).toBeInTheDocument();
    expect(within(preview).getByText('Chat')).toBeInTheDocument();
    expect(within(preview).getByText('Flashcards')).toBeInTheDocument();
    expect(within(preview).getByText('Quizzes')).toBeInTheDocument();
  });

  it('uses the approved lifelong-learning copy and actual responsive painting', () => {
    render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    const heading = screen.getByRole('heading', { level: 1, name: 'For the endlessly curious.' });
    expect(heading.querySelector('em')).toHaveTextContent('curious.');
    expect(screen.getByText('Bring your notes, documents and ideas together. Explore your sources, ask better questions and turn knowledge into understanding.')).toBeInTheDocument();
    const artwork = document.querySelector<HTMLImageElement>('.landing-art img')!;
    expect(artwork).toHaveAttribute('alt', '');
    expect(artwork.srcset).toContain('water-lilies');
    expect(screen.getByText('Chapter 3 · Page 12')).toBeInTheDocument();
    expect(within(document.querySelector('.landing-proof')!).getByText('Source used: Biology · Cell transport')).toBeInTheDocument();
    expect(screen.queryByText(/Grounded in your source|p\\. 12/)).not.toBeInTheDocument();
  });

  it('preserves all section destinations and connects the secondary hero action to the explanation', () => {
    render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    const navigation = screen.getByRole('navigation', { name: 'Main navigation' });
    within(navigation).getAllByRole('link').forEach((link) => {
      expect(document.getElementById(link.getAttribute('href')!.slice(1))).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /See how it works/ })).toHaveAttribute('href', '#product');
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#landing-content');
    expect(screen.getByText('Illustrative example · from source to understanding')).toBeInTheDocument();
    expect(screen.queryByText(/10,000\+|50K\+|99%/)).not.toBeInTheDocument();
  });

  it('keeps all Start exploring actions and the admin handler connected', async () => {
    const user = userEvent.setup();
    const onGetStarted = vi.fn();
    const onAdminLogin = vi.fn();
    render(<LandingPage onGetStarted={onGetStarted} onAdminLogin={onAdminLogin} />);
    for (const button of screen.getAllByRole('button', { name: 'Start exploring' })) await user.click(button);
    expect(onGetStarted).toHaveBeenCalledTimes(3);
    await user.click(screen.getByRole('button', { name: 'Admin Access' }));
    expect(onAdminLogin).toHaveBeenCalledTimes(1);
  });

  it('opens the mobile disclosure by keyboard and restores focus on Escape', async () => {
    const user = userEvent.setup();
    render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    const menu = screen.getByRole('button', { name: 'Open navigation' });
    menu.focus();
    await user.keyboard('{Enter}');
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(document.body.style.overflow).toBe('hidden');
    expect(within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('link', { name: 'Product' })).toHaveFocus();
    await user.keyboard('{Shift>}{Tab}{/Shift}');
    expect(menu).toHaveFocus();
    await user.tab();
    expect(within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('link', { name: 'Product' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(menu).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument();
  });

  it('closes the mobile disclosure after a section is selected', async () => {
    const user = userEvent.setup();
    render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    const features = within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('link', { name: 'Product' });
    features.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Open navigation' })).toHaveAttribute('aria-expanded', 'false');
    expect(document.body.style.overflow).toBe('');
    expect(screen.getByRole('button', { name: 'Open navigation' })).toHaveFocus();
  });

  it('releases the menu scroll lock on auth entry, desktop resize, and unmount', async () => {
    const user = userEvent.setup();
    const onGetStarted = vi.fn();
    const { unmount } = render(<LandingPage onGetStarted={onGetStarted} onAdminLogin={vi.fn()} />);
    const open = () => user.click(screen.getByRole('button', { name: 'Open navigation' }));
    await open();
    await user.click(screen.getAllByRole('button', { name: 'Start exploring' })[0]);
    expect(onGetStarted).toHaveBeenCalledOnce();
    expect(document.body.style.overflow).toBe('');
    await open();
    vi.stubGlobal('innerWidth', 1440);
    fireEvent.resize(window);
    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
    expect(screen.getByRole('link', { name: 'Acadira AI home' })).toHaveFocus();
    await open();
    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it('uses the scrolled navigation state on initial load and later scrolling', () => {
    const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(100);
    const { container } = render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    expect(container.querySelector('header')).toHaveClass('is-scrolled');
    scrollY.mockReturnValue(0);
    fireEvent.scroll(window);
    expect(container.querySelector('header')).not.toHaveClass('is-scrolled');
  });

  it('exposes the shared theme switch from the navigation', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} /></ThemeProvider>);
    await user.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(document.documentElement).toHaveClass('dark');
    await user.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    expect(document.documentElement).toHaveClass('light');
  });

  it('tells the full learning story without invented proof or unsupported inputs', () => {
    render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    for (const name of [
      'Bring what you know. Discover what you don’t.',
      'From source to understanding.',
      'Curiosity has no syllabus.',
      'A workspace worth returning to',
      'Make room for curiosity.',
    ]) expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    expect(screen.getByText('PDF, TXT, DOCX, MD, RTF and PPTX')).toBeInTheDocument();
    expect(screen.getByText('Educational exploration, not clinical advice.')).toBeInTheDocument();
    expect(document.querySelector('#testimonials')).not.toBeInTheDocument();
    expect(document.querySelector('[role="tab"]')).not.toBeInTheDocument();
    expect(screen.getByText('Learning tools')).toBeInTheDocument();
  });

  it('shows the same illustrative reading content in both theme examples', () => {
    render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    const day = screen.getByRole('figure', { name: 'Glacier Day · illustrative reading view' });
    const night = screen.getByRole('figure', { name: 'Glacier Night · illustrative reading view' });
    expect(day.querySelector('.landing-theme-reading')?.textContent).toBe(night.querySelector('.landing-theme-reading')?.textContent);
  });

  it('keeps every footer destination real and preserves support and admin', () => {
    render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    const footer = screen.getByRole('contentinfo');
    for (const link of within(footer).getAllByRole('link')) {
      const href = link.getAttribute('href')!;
      if (href.startsWith('#')) expect(document.getElementById(href.slice(1))).toBeInTheDocument();
      else expect(href).toBe('https://github.com/Ronak-IIITD/acadria_AI/issues');
    }
    expect(within(footer).getByRole('link', { name: 'Support' })).toBeInTheDocument();
    expect(within(footer).queryByText(/Pricing|Privacy|Terms|Reviews/)).not.toBeInTheDocument();
  });
});
