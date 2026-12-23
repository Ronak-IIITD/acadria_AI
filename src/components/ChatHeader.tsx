import React from 'react';
import AIBookIcon from './icons/AIBookIcon';
import ThemeToggle from './ThemeToggle';
import { PanelLeft, FileText, ChartNoAxesColumn, Columns2, Keyboard, Search } from 'lucide-react';

interface ChatHeaderProps {
  onMenuClick: () => void;
  onHome: () => void;
  fileCount: number;
  title?: string;
  onSplit?: () => void;
  onProgressClick?: () => void;
  onStudio?: () => void;
  onSearch?: () => void;
  onShortcuts?: () => void;
}

const ChatHeader: React.FC<ChatHeaderProps> = ({
  onMenuClick,
  onHome,
  fileCount,
  title, onSplit,
  onProgressClick, onStudio, onSearch, onShortcuts
}) => {
  return (
    <header className="workspace-header">
      <div className="workspace-header-brand">
        <button onClick={onMenuClick} className="button-icon" aria-label="Toggle menu">
          <PanelLeft size={19} aria-hidden="true" />
        </button>
        <button onClick={onHome} className="workspace-home" aria-label="Return to home">
          <AIBookIcon className="workspace-brand-mark" title="" />
          <span>Acadira <span>AI</span></span>
        </button>
      </div>
      <div className="workspace-header-title"><h1 className="workspace-heading truncate" title={title}>{title || 'Study workspace'}</h1></div>
      <div className="workspace-header-actions">
        {onStudio && <button className="button-ghost" aria-label="Study Studio" onClick={onStudio}>Studio</button>}
        {onSearch && <button className="button-icon" aria-label="Search and commands" aria-keyshortcuts="Control+K Meta+K" title="Search and commands (Ctrl/Cmd+K)" onClick={onSearch}><Search size={18} aria-hidden="true" /></button>}
        {onShortcuts && <button className="button-icon" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={onShortcuts}><Keyboard size={18} aria-hidden="true" /></button>}
        {onSplit && <button className="button-icon" onClick={onSplit} title="Enter split view" aria-label="Enter split view"><Columns2 size={17} /></button>}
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
