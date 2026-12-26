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

describe('Acadira landing', () => {
  it('keeps the logo home link named without duplicate image labels', () => {
    render(<LandingPage onGetStarted={vi.fn()} />);
    const home = screen.getByRole('link', { name: 'Acadira AI home' });
    expect(home).toHaveAttribute('href', '#home');
    expect(home.querySelector('.brand-logo-wordmark')).toHaveTextContent('Acadira AI');
    expect(within(home).queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows an explicitly illustrative workspace with sources, chat, and practice', () => {
    render(<LandingPage onGetStarted={vi.fn()} />);
    const demo = within(screen.getByRole('figure', { name: /illustrative computer networks lecture/ }));
    expect(demo.getByText('Sources')).toBeInTheDocument();
    expect(demo.getByRole('button', { name: /Why does TCP/ })).toHaveAttribute('aria-pressed', 'true');
    const passage = demo.getByLabelText('Cited passage');
    fireEvent.click(demo.getByRole('button', { name: /Cited passage/ }));
    expect(passage).toHaveClass('is-cited');
    expect(passage).toHaveTextContent(/retransmits/);
    fireEvent.click(demo.getByText(/What does an acknowledgment/));
    expect(passage).not.toHaveClass('is-cited');
    expect(passage).toHaveTextContent(/cumulative acknowledgment/);
  });

  it('reserves space for one landscape and an interactive companion', () => {
    render(<LandingPage onGetStarted={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 1, name: 'A world of knowledge awaits.' })).toBeVisible();
    expect(screen.getByText(/Bring a lecture or PDF/)).toBeVisible();
    const artwork = document.querySelector<HTMLImageElement>('.landing-hero img')!;
    expect(artwork).toHaveAttribute('alt', '');
    expect(artwork).toHaveAttribute('src', '/images/field-home.png');
    expect(document.querySelectorAll('img[src="/images/field-home.png"]')).toHaveLength(1);
    expect(artwork).toHaveAttribute('width', '1472');
    expect(artwork).toHaveAttribute('height', '824');
    const cat = screen.getByRole('button', { name: 'Wake the cat' });
    fireEvent.click(cat);
    expect(cat).toHaveClass('is-awake');
  });

  it('preserves all section destinations and connects the secondary hero action to the explanation', () => {
    render(<LandingPage onGetStarted={vi.fn()} />);
    const navigation = screen.getByRole('navigation', { name: 'Main navigation' });
    within(navigation).getAllByRole('link').forEach((link) => {
      expect(document.getElementById(link.getAttribute('href')!.slice(1))).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /See how it works/ })).toHaveAttribute('href', '#product');
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#landing-content');
    expect(document.querySelector('#tools #features')).toBeInTheDocument();
    expect(document.querySelector('#students #about')).toBeInTheDocument();
    expect(screen.getByText('Interactive sample')).toBeInTheDocument();
    expect(screen.queryByText(/10,000\+|50K\+|99%/)).not.toBeInTheDocument();
  });

  it('keeps all Start exploring actions connected', async () => {
    const user = userEvent.setup();
    const onGetStarted = vi.fn();
    render(<LandingPage onGetStarted={onGetStarted} />);
    for (const button of screen.getAllByRole('button', { name: 'Start exploring' })) await user.click(button);
    expect(onGetStarted).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole('button', { name: 'Admin Access' })).not.toBeInTheDocument();
  });

  it('opens the mobile disclosure by keyboard and restores focus on Escape', async () => {
    const user = userEvent.setup();
    render(<LandingPage onGetStarted={vi.fn()} />);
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
    render(<LandingPage onGetStarted={vi.fn()} />);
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
    const { unmount } = render(<LandingPage onGetStarted={onGetStarted} />);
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
    const { container } = render(<LandingPage onGetStarted={vi.fn()} />);
    expect(container.querySelector('header')).toHaveClass('is-scrolled');
    scrollY.mockReturnValue(0);
    fireEvent.scroll(window);
    expect(container.querySelector('header')).not.toHaveClass('is-scrolled');
  });

  it('exposes the shared theme switch from the navigation', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><LandingPage onGetStarted={vi.fn()} /></ThemeProvider>);
    await user.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(document.documentElement).toHaveClass('dark');
    await user.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    expect(document.documentElement).toHaveClass('light');
  });

  it('tells the full learning story without invented proof or unsupported inputs', () => {
    render(<LandingPage onGetStarted={vi.fn()} />);
    for (const name of [
      'Start with the question you actually have.',
      'Select it. Save it. Recall it.',
      'A missed answer is a place to begin.',
      'One lecture. More than one way in.',
      'Stay curious.',
    ]) expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    expect(screen.getByText('PDF, TXT, DOCX, MD, RTF, PPTX, PNG and JPG')).toBeInTheDocument();
    expect(screen.getByText(/Educational exploration, not clinical advice/)).toBeInTheDocument();
    expect(document.querySelector('#testimonials')).not.toBeInTheDocument();
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    fireEvent.click(screen.getByText('Schedule this review'));
    expect(screen.getByText('Due today')).toBeVisible();
    fireEvent.click(screen.getByText('The retransmission timer expires'));
    expect(screen.getByText('Recalled')).toBeVisible();
  });

  it('keeps the keyboard-selected tool across theme changes', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><LandingPage onGetStarted={vi.fn()} /></ThemeProvider>);
    screen.getByRole('tab', { name: 'Notes' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Flashcards' })).toHaveFocus();
    const text = screen.getByRole('tabpanel').textContent;
    await user.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(screen.getByRole('tabpanel', { name: 'Flashcards' }).textContent).toBe(text);
  });

  it('keeps every footer destination real and preserves support', () => {
    render(<LandingPage onGetStarted={vi.fn()} />);
    const footer = screen.getByRole('contentinfo');
    for (const link of within(footer).getAllByRole('link')) {
      const href = link.getAttribute('href')!;
      if (href.startsWith('#')) expect(document.getElementById(href.slice(1))).toBeInTheDocument();
      else expect(href).toMatch(/^https:\/\/github\.com\/Ronak-IIITD\/acadria_AI(\/issues)?$/);
    }
    expect(within(footer).getByRole('link', { name: 'Support' })).toBeInTheDocument();
    expect(within(footer).queryByText(/Pricing|Privacy|Terms|Reviews/)).not.toBeInTheDocument();
  });
});
