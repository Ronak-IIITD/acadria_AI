import React from 'react';
import { useClerk } from '@clerk/react';
import AIBookIcon from './icons/AIBookIcon';
import ThemeToggle from './ThemeToggle';
import { PanelLeft, FileText, ChartNoAxesColumn } from 'lucide-react';

interface ChatHeaderProps {
  onMenuClick: () => void;
  fileCount: number;
  onProgressClick?: () => void;
}

const ChatHeader: React.FC<ChatHeaderProps> = ({ 
  onMenuClick, 
  fileCount,
  onProgressClick
}) => {
  const { signOut } = useClerk();

  const handleLogoClick = async () => {
    if (window.confirm('Return to home? You will be logged out.')) {
      try {
        await signOut();
        localStorage.removeItem('chatHistory');
      } catch (error) {
        console.error('Logout error:', error);
      }
    }
  };

  return (
    <header className="workspace-header">
      <div className="workspace-header-brand">
        <button onClick={onMenuClick} className="button-icon" aria-label="Toggle menu">
          <PanelLeft size={19} aria-hidden="true" />
        </button>
        <button onClick={handleLogoClick} className="workspace-home" aria-label="Return to home">
          <span className="workspace-brand-mark"><AIBookIcon className="h-5 w-5" /></span>
          <span>Acadira <span>AI</span></span>
        </button>
      </div>
      <div className="workspace-header-title"><h1 className="workspace-heading">Study workspace</h1><span>A little space to think.</span></div>
      <div className="workspace-header-actions">
        <div className="workspace-source-count">
          <FileText size={15} aria-hidden="true" />
          <span>{fileCount} source{fileCount !== 1 ? 's' : ''} selected</span>
        </div>
        {onProgressClick && <button onClick={onProgressClick} className="button-icon" aria-label="View study progress"><ChartNoAxesColumn size={20} aria-hidden="true" /></button>}
        <ThemeToggle />
      </div>
    </header>
  );
};

export default ChatHeader;
