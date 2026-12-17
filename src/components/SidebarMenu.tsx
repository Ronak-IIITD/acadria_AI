import React, { useEffect, useLayoutEffect, useState, useContext, useRef } from 'react';
import { SignOutButton, useUser } from '@clerk/react';
import FileUpload from './FileUpload';
import FileList from './FileList';
import AIBookIcon from './icons/AIBookIcon';
import SettingsPanel, { type SettingsSection } from './SettingsPanel';
import { ThemeContext } from '../contexts/theme';
import { clearOnSignOut } from '../lib/studyStorage';
import type { StudyFile } from '../types';

interface SidebarMenuProps {
  isOpen: boolean;
  onClose: () => void;
  files: StudyFile[];
  selectedFileIds: Set<string>;
  onFilesAdded: (files: StudyFile[]) => void;
  onToggleFile: (fileId: string) => void;
  onSelectAll: () => void;
  onFileView: (file: StudyFile) => void;
  onFileDelete: (fileId: string) => void;
  onGenerateFlashcards: (file: StudyFile) => void;
  onGenerateQuiz: (file: StudyFile) => void;
  onGenerateSummary: (file: StudyFile) => void;
  onGenerateTakeaways: (file: StudyFile) => void;
  flashcardCounts?: Record<string, number>;
  onStudyFlashcards: (file: StudyFile) => void;
}

const SidebarMenu: React.FC<SidebarMenuProps> = ({
  isOpen,
  onClose,
  files,
  selectedFileIds,
  onFilesAdded,
  onToggleFile,
  onSelectAll,
  onFileView,
  onFileDelete,
  onGenerateFlashcards,
  onGenerateQuiz,
  onGenerateSummary,
  onGenerateTakeaways,
  flashcardCounts,
  onStudyFlashcards,
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 1280px)').matches);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('account');
  const { theme, toggleTheme } = useContext(ThemeContext);

  const { user } = useUser();

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1280px)');
    const update = () => setIsDesktop(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!isOpen || isDesktop || !isVisible) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const panel = sidebarRef.current!;
    const otherDialogOpen = () => document.querySelector('dialog[open], [aria-modal="true"]:not(.workspace-sources)');
    const focusable = () => Array.from(panel.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"]',
    )).filter(element => {
      const closedDetails = element.closest('details:not([open])');
      return !element.closest('[hidden], .hidden') && (!closedDetails || element === closedDetails.querySelector('summary'));
    });
    const frame = requestAnimationFrame(() => panel.querySelector<HTMLButtonElement>('[aria-label="Close menu"]')?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (otherDialogOpen()) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      } else if (event.key === 'Tab') {
        const controls = focusable();
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    const containFocus = (event: FocusEvent) => {
      if (!otherDialogOpen() && !panel.contains(event.target as Node)) focusable()[0]?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', containFocus);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', containFocus);
      if (!window.matchMedia('(min-width: 1280px)').matches && previousFocus?.isConnected) previousFocus.focus();
    };
  }, [isOpen, isDesktop, isVisible]);

  const handleLogoutCleanup = () => {
    clearOnSignOut(user?.id);
    setShowProfileMenu(false);
    onClose();
  };

  const openSettings = (section: SettingsSection = 'account') => {
    setSettingsSection(section);
    setShowSettings(true);
    setShowProfileMenu(false);
  };

  useEffect(() => {
    if (isOpen) {
      // Show the component
      setIsAnimating(true);
      // Trigger animation after mount - use double RAF for reliable transition
      let secondFrame = 0;
      const firstFrame = requestAnimationFrame(() => {
        secondFrame = requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
      return () => {
        cancelAnimationFrame(firstFrame);
        cancelAnimationFrame(secondFrame);
      };
    } else {
      // Start closing animation
      setIsVisible(false);
      // Wait for animation to complete before unmounting
      const timer = setTimeout(() => {
        setIsAnimating(false);
      }, 300); // Match this with CSS transition duration
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  return (
    <>
      {/* Overlay */}
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close sources"
        className="workspace-source-overlay fixed inset-0 bg-overlay z-40"
        onClick={onClose}
        style={{
          opacity: isVisible ? 1 : 0,
          pointerEvents: isOpen ? 'auto' : 'none',
          transition: 'opacity 300ms ease-in-out',
          display: isAnimating ? undefined : 'none'
        }}
      />

      {/* Sidebar */}
      <div 
        ref={sidebarRef}
        className={`workspace-sources fixed left-0 top-0 bottom-0 w-80 z-50 overflow-y-auto flex-col ${isAnimating ? 'is-open' : ''}`}
        aria-label="Study sources"
        role={isOpen && !isDesktop ? 'dialog' : 'complementary'}
        aria-modal={isOpen && !isDesktop ? true : undefined}
        aria-hidden={!isDesktop && !isOpen ? true : undefined}
        inert={!isDesktop && !isOpen ? true : undefined}
        style={{
          transform: isVisible ? 'translateX(0)' : 'translateX(-100%)',
          transition: 'transform 300ms cubic-bezier(0.4, 0, 0.2, 1)'
        }}
      >
        {/* Header */}
        <div className="workspace-library-heading flex items-center justify-between px-4 py-3 sticky top-0 z-10">
          <div className="flex items-center gap-2">
            <AIBookIcon className="h-9 w-9" title="" />
            <span className="font-semibold text-sm" style={{ color: 'var(--color-text-primary)' }}>
              Sources <span className="workspace-library-count">{files.length}</span>
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-hover  transition-colors"
            aria-label="Close menu"
          >
            <svg className="w-5 h-5" style={{ color: 'var(--color-text-secondary)' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Menu Content */}
        <div className="flex-1 overflow-y-auto">
          {/* File Upload */}
          <div className="workspace-library-upload px-4 py-4">
            <FileUpload onFilesAdded={onFilesAdded} />
          </div>

          {/* Files List */}
          <div className="workspace-library-files px-4 pb-4">
            <FileList
              files={files}
              selectedFileIds={selectedFileIds}
              onToggleFile={onToggleFile}
              onSelectAll={onSelectAll}
              onDelete={onFileDelete}
              onView={onFileView}
              flashcardCounts={flashcardCounts}
              onGenerateFlashcards={onGenerateFlashcards}
              onStudyFlashcards={onStudyFlashcards}
              onGenerateQuiz={onGenerateQuiz}
              onGenerateSummary={onGenerateSummary}
              onGenerateKeyTakeaways={onGenerateTakeaways}
            />
            <p className="workspace-library-hint">You choose the material.<br />Only selected sources inform your answers.</p>
          </div>

        </div>

        {/* User Profile Section - Fixed at bottom */}
        <div className="workspace-profile border-t sticky bottom-0" style={{
          borderColor: 'var(--color-border-light)',
          background: 'var(--color-bg-secondary)'
        }}>
          {/* Profile Menu Dropdown */}
          {showProfileMenu && (
            <div className="px-4 py-3 space-y-1 border-t" style={{ borderColor: 'var(--color-border-light)' }}>
              <button 
                onClick={() => openSettings('account')}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-hover  transition-colors text-left"
              >
                <svg className="w-4 h-4" style={{ color: 'var(--color-text-primary)' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <span className="text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>Settings</span>
              </button>

              {/* Dark Mode Toggle */}
               <button 
                 onClick={toggleTheme}
                 role="switch"
                 aria-label="Dark mode"
                 aria-checked={theme === 'dark'}
                className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-hover  transition-colors text-left"
              >
                <div className="flex items-center gap-3">
                  <svg className="w-4 h-4" style={{ color: 'var(--color-text-primary)' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                  </svg>
                  <span className="text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>Dark mode</span>
                </div>
                <div 
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                    theme === 'dark' ? 'workspace-switch-on' : 'workspace-switch-off'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-surface transition-transform ${
                      theme === 'dark' ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </div>
              </button>

              {/* Log Out */}
              <SignOutButton signOutOptions={{ redirectUrl: '/' }}>
                <button 
                  onClick={handleLogoutCleanup}
                  className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-error-soft  transition-colors text-left group"
                >
                  <svg className="w-4 h-4 group-hover:text-error  transition-colors" style={{ color: 'var(--color-text-primary)' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                  </svg>
                  <span className="text-sm font-medium group-hover:text-error  transition-colors" style={{ color: 'var(--color-text-primary)' }}>Log out</span>
                </button>
              </SignOutButton>
            </div>
          )}

          {/* Profile Button */}
          <button 
            onClick={() => setShowProfileMenu(!showProfileMenu)}
            className="w-full flex items-center justify-between px-4 py-3 hover:bg-hover  transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full flex items-center justify-center font-semibold text-sm text-on-action overflow-hidden" style={{
                background: 'var(--color-action)',
                color: 'var(--color-on-action)'
              }}>
                {user?.imageUrl ? (
                  <img src={user.imageUrl} alt="Profile" className="w-full h-full object-cover" />
                ) : (
                  (user?.firstName?.[0] || user?.emailAddresses[0]?.emailAddress?.[0] || 'U')
                )}
              </div>
              <div className="text-left">
                <div className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                  {user?.fullName || user?.emailAddresses[0]?.emailAddress?.split('@')[0] || 'User'}
                </div>
                <div className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>Account options</div>
              </div>
            </div>
            <svg 
              className={`w-4 h-4 transition-transform ${showProfileMenu ? 'rotate-180' : ''}`} 
              style={{ color: 'var(--color-text-secondary)' }} 
              fill="none" 
              stroke="currentColor" 
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
        </div>
      </div>

      {/* Settings Panel */}
      <SettingsPanel
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        activeSection={settingsSection}
        onNavigate={setSettingsSection}
      />
    </>
  );
};

export default SidebarMenu;
