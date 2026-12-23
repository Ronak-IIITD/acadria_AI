import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ChatHeader from '../ChatHeader';
import { ThemeContext } from '../../contexts/theme';

describe('ChatHeader', () => {
  const defaultProps = {
    onMenuClick: vi.fn(),
    onHome: vi.fn(),
    fileCount: 0,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders with correct branding (Acadira AI)', () => {
    render(<ChatHeader {...defaultProps} />);
    
    expect(screen.getByText(/Acadira/)).toBeInTheDocument();
    expect(screen.getByText('AI')).toBeInTheDocument();
  });

  it('keeps workspace navigation and theme switching directly available', () => {
    const toggleTheme = vi.fn();
    render(
      <ThemeContext.Provider value={{ theme: 'light', toggleTheme }}>
        <ChatHeader {...defaultProps} />
      </ThemeContext.Provider>
    );
    expect(screen.getByRole('heading', { name: 'Study workspace', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return to home' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Toggle menu' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(toggleTheme).toHaveBeenCalledTimes(1);
  });

  it('displays correct file count for single file', () => {
    render(<ChatHeader {...defaultProps} fileCount={1} />);
    
    expect(screen.getByText('1 source selected')).toBeInTheDocument();
  });

  it('displays correct file count for multiple files', () => {
    render(<ChatHeader {...defaultProps} fileCount={3} />);
    
    expect(screen.getByText('3 sources selected')).toBeInTheDocument();
  });

  it('displays zero files correctly', () => {
    render(<ChatHeader {...defaultProps} fileCount={0} />);
    
    expect(screen.getByText('0 sources selected')).toBeInTheDocument();
  });

  it('calls onMenuClick when menu button is clicked', () => {
    const mockClick = vi.fn();
    render(<ChatHeader {...defaultProps} onMenuClick={mockClick} />);
    
    const menuButton = screen.getByLabelText('Toggle menu');
    fireEvent.click(menuButton);
    
    expect(mockClick).toHaveBeenCalledTimes(1);
  });

  it('renders progress button when onProgressClick is provided', () => {
    const mockProgressClick = vi.fn();
    render(
      <ChatHeader 
        {...defaultProps} 
        onProgressClick={mockProgressClick} 
      />
    );
    
    expect(screen.getByLabelText('View study progress')).toBeInTheDocument();
  });

  it('does not render progress button when onProgressClick is not provided', () => {
    render(<ChatHeader {...defaultProps} />);
    
    expect(screen.queryByLabelText('View study progress')).not.toBeInTheDocument();
  });

  it('calls onProgressClick when progress button is clicked', () => {
    const mockProgressClick = vi.fn();
    render(
      <ChatHeader 
        {...defaultProps} 
        onProgressClick={mockProgressClick} 
      />
    );
    
    const progressButton = screen.getByLabelText('View study progress');
    fireEvent.click(progressButton);
    
    expect(mockProgressClick).toHaveBeenCalledTimes(1);
  });

  it('renders return to home button with correct aria-label', () => {
    render(<ChatHeader {...defaultProps} />);
    
    expect(screen.getByLabelText('Return to home')).toBeInTheDocument();
  });

  it('exposes labeled search and shortcut buttons only when provided', () => {
    const onSearch = vi.fn();
    const onShortcuts = vi.fn();
    const { rerender } = render(<ChatHeader {...defaultProps} onSearch={onSearch} onShortcuts={onShortcuts} />);
    const search = screen.getByRole('button', { name: 'Search and commands' });
    expect(search).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K');
    fireEvent.click(search);
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
    expect(onSearch).toHaveBeenCalledOnce();
    expect(onShortcuts).toHaveBeenCalledOnce();
    rerender(<ChatHeader {...defaultProps} />);
    expect(screen.queryByRole('button', { name: 'Search and commands' })).not.toBeInTheDocument();
  });

  it('returns to Home from the brand without a confirmation dialog', () => {
    const onHome = vi.fn();
    render(<ChatHeader {...defaultProps} onHome={onHome} />);

    fireEvent.click(screen.getByLabelText('Return to home'));

    expect(onHome).toHaveBeenCalledTimes(1);
  });
});
