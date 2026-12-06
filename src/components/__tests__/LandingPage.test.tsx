import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within, fireEvent, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LandingPage from '../LandingPage';
import { ThemeProvider } from '../../contexts/ThemeContext';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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

  it('keeps the two-line headline readable and describes document-level source references', () => {
    render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    const heading = screen.getByRole('heading', { level: 1, name: 'Study your notes. Understand them.' });
    expect(heading.querySelectorAll('br')).toHaveLength(1);
    expect(heading).toHaveTextContent('Study your notes. Understand them.');
    expect(screen.getByText('Chapter 3 · Page 12')).toBeInTheDocument();
    expect(screen.getByText('Source used: Biology · Cell transport')).toBeInTheDocument();
    expect(screen.queryByText(/Grounded in your source|p\\. 12/)).not.toBeInTheDocument();
  });

  it('preserves all section destinations and connects the secondary hero action to the explanation', () => {
    render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    const navigation = screen.getByRole('navigation', { name: 'Main navigation' });
    within(navigation).getAllByRole('link').forEach((link) => {
      expect(document.querySelector(link.getAttribute('href')!)).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /See how it works/ })).toHaveAttribute('href', '#why-it-works');
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#landing-content');
    expect(screen.getByText(/Illustrative example/)).toBeInTheDocument();
    expect(screen.queryByText(/10,000\+|50K\+|99%/)).not.toBeInTheDocument();
  });

  it('keeps both Get started actions and the admin handler connected', async () => {
    const user = userEvent.setup();
    const onGetStarted = vi.fn();
    const onAdminLogin = vi.fn();
    render(<LandingPage onGetStarted={onGetStarted} onAdminLogin={onAdminLogin} />);
    for (const button of screen.getAllByRole('button', { name: 'Get started' })) await user.click(button);
    expect(onGetStarted).toHaveBeenCalledTimes(2);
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
    await user.tab();
    expect(within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('link', { name: 'Home' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(menu).toHaveFocus();
    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument();
  });

  it('closes the mobile disclosure after a section is selected', async () => {
    const user = userEvent.setup();
    render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    const features = within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('link', { name: 'Features' });
    features.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Open navigation' })).toHaveAttribute('aria-expanded', 'false');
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
});
