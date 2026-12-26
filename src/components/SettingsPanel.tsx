import { useId, useState, useContext, FC } from 'react';
import { ThemeContext } from '../contexts/theme';
import { useClerk, useUser } from '@clerk/react';
import { clearStudyData, sharedDeviceKey } from '../lib/studyStorage';
import { request, type Item } from '../services/library';
import WorkspaceDialog from './WorkspaceDialog';
import { companionVisible, setCompanionVisible } from '../lib/companionPreference';

export type SettingsSection = 'account' | 'personalization' | 'data';

interface SettingsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (section: SettingsSection) => void;
  activeSection: SettingsSection;
}

const sections = [
  { value: 'account', label: 'Account', path: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z' },
  { value: 'personalization', label: 'Personalization', path: 'M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01' },
  { value: 'data', label: 'Data Controls', path: 'M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4' },
] as const;

const SettingsPanel: FC<SettingsPanelProps> = ({ isOpen, onClose, onNavigate, activeSection }) => {
  const controlId = useId();
  const { preference, setPreference } = useContext(ThemeContext);
  const { user } = useUser();

  const [preferenceError, setPreferenceError] = useState(false);
  if (!isOpen) return null;

  return (
      <WorkspaceDialog label="Settings" onClose={onClose} className="workspace-settings" dismissOnBackdrop>
        <div 
          className="workspace-settings-layout relative w-full max-w-4xl h-[85vh] rounded-2xl shadow-2xl flex overflow-hidden"
          style={{ background: 'var(--color-bg-primary)' }}
        >
          {/* Sidebar */}
          <div className="workspace-settings-nav w-60 border-r flex flex-col" style={{ 
            background: 'var(--color-bg-elevated)',
            borderColor: 'var(--color-border-light)' 
          }}>
            {/* Header */}
            <div className="p-4 border-b flex items-center justify-between" style={{ borderColor: 'var(--color-border-light)' }}>
              <h2 className="text-lg font-semibold" style={{ color: 'var(--color-text-primary)' }}>Settings</h2>
              <button
                onClick={onClose}
                className="p-1 rounded-lg hover:bg-hover  transition-colors"
                aria-label="Close settings"
              >
                <svg className="w-5 h-5" style={{ color: 'var(--color-text-secondary)' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Menu Items */}
            <div className="workspace-settings-tabs flex-1 p-2 space-y-1">
              {sections.map(section => <button
                key={section.value}
                onClick={() => onNavigate(section.value)}
                aria-pressed={activeSection === section.value}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-left ${
                  activeSection === section.value ? 'bg-selected' : 'hover:bg-hover'
                }`}
              >
                <svg className="w-5 h-5" style={{ color: 'var(--color-text-primary)' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={section.path} />
                </svg>
                <span className="text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>{section.label}</span>
              </button>)}
            </div>
          </div>

          {/* Content Area */}
          <div className="workspace-settings-content flex-1 min-w-0 overflow-y-auto">
            {/* Account Section */}
            {activeSection === 'account' && (
              <div className="p-6 space-y-6">
                <h2 className="text-xl font-bold">Account</h2>
                {user ? <Profile onClose={onClose} /> : <p>Waiting for your account…</p>}
              </div>
            )}

            {activeSection === 'personalization' && (
              <div className="p-6 space-y-6">
                <h2 className="text-xl font-bold">Personalization</h2>
                {/* Theme */}
                <div>
                  <label htmlFor={`${controlId}-theme`} className="text-sm font-semibold mb-2 block" style={{ color: 'var(--color-text-primary)' }}>Theme</label>
                  <select
                    id={`${controlId}-theme`}
                    value={preference ?? 'system'}
                    onChange={(e) => {
                      const choice = e.currentTarget.value;
                      if (choice === 'system' || choice === 'light' || choice === 'dark') setPreference?.(choice);
                    }}
                    className="w-full px-4 py-2.5 rounded-lg border transition-colors"
                    style={{
                      background: 'var(--color-bg-elevated)',
                      borderColor: 'var(--color-border-medium)',
                      color: 'var(--color-text-primary)'
                    }}
                  >
                    <option value="system">System</option>
                    <option value="light">Canvas · Light</option>
                    <option value="dark">Forest · Dark</option>
                  </select>
                </div>

                <label className="flex items-center gap-3">
                  <input type="checkbox" defaultChecked={companionVisible()} onChange={event => {
                    const saved = setCompanionVisible(event.currentTarget.checked);
                    if (!saved) event.currentTarget.checked = companionVisible();
                    setPreferenceError(!saved);
                  }} />
                  Show the cat on the welcome page in this browser
                </label>
                {preferenceError && <p role="alert">Could not save this preference. Check browser storage permissions.</p>}
              </div>
            )}
            {activeSection === 'data' && user && <DataControls key={user.id} owner={user.id} />}
          </div>
        </div>
      </WorkspaceDialog>
  );
};

function Profile({ onClose }: { onClose: () => void }) {
  const { user } = useUser();
  const clerk = useClerk();
  if (!user) return null;
  return <>
    <dl className="space-y-4 break-words">
      <div><dt className="font-semibold">Name</dt><dd>{user.fullName || user.firstName || 'No name set'}</dd></div>
      <div><dt className="font-semibold">Email</dt>
        <dd>{user.primaryEmailAddress?.emailAddress || user.emailAddresses[0]?.emailAddress || 'No email set'}</dd>
      </div>
      {user.createdAt && <div><dt className="font-semibold">Member since</dt><dd>{user.createdAt.toLocaleDateString()}</dd></div>}
    </dl>
    <p>Before closing your Clerk account, delete your Studio library in Data Controls to revoke access codes,
      delete documents in Sources and clear each browser. Closing your account alone leaves study data and shared codes active.</p>
    <button type="button" className="px-4 py-2 rounded-lg bg-action text-on-action"
      onClick={() => { onClose(); clerk.openUserProfile(); }}>Manage profile</button>
  </>;
}

function DataControls({ owner }: { owner: string }) {
  const key = sharedDeviceKey(owner);
  const [clear, setClear] = useState(() => {
    try { return localStorage.getItem(key) === 'true'; } catch { return false; }
  });
  const [error, setError] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [notice, setNotice] = useState('');

  async function clearLibrary() {
    setClearing(true);
    setNotice('');
    try {
      const { items } = await request<{ items: Item[] }>('library');
      if (!items.length) return setNotice('Your Studio library is empty.');
      if (!window.confirm(`Delete ${items.length} saved item(s) and revoke all Studio access codes? This cannot be undone.`)) return;
      await request('library/clear', 'POST', { revisions: Object.fromEntries(items.map(i => [i.id, i.revision])) });
      setNotice('Studio library deleted and access codes revoked.');
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : 'Could not confirm library deletion.');
    } finally { setClearing(false); }
  }

  function changePreference(enabled: boolean) {
    try {
      localStorage.setItem(key, String(enabled));
      setClear(enabled);
      setError(false);
    } catch { setError(true); }
  }

  function clearData() {
    if (!window.confirm('Clear chats, flashcards, spaces, reading history and bookmarks in this browser and reload? This cannot be undone.')) return;
    try {
      clearStudyData(owner);
      window.location.reload();
    } catch { setError(true); }
  }

  return <div className="p-6 space-y-6">
    <h2 className="text-xl font-bold">Data Controls</h2>
    <p>Chat history clears when you sign out. Flashcards, spaces, reading history and bookmarks stay in this browser by default. On shared devices, clear these records before leaving.</p>
    <label className="flex gap-3 items-start">
      <input type="checkbox" checked={clear} onChange={event => changePreference(event.target.checked)} />
      Clear my local study data each time I sign out or switch accounts
    </label>
    <p>Clearing this browser leaves your uploaded documents, synced highlights and account intact. Delete documents in Sources.</p>
    <button type="button" className="px-4 py-2 rounded-lg border border-error text-error"
      onClick={clearData}>Clear my local study data</button>
    {error && <p role="alert">Could not update browser storage. Check your browser permissions and try again.</p>}
    <h3 className="font-semibold">Studio library</h3>
    <p>Generation requests and previews, space backups, saved notes, excerpts, decks, tasks, quiz results and access codes stay on the server after clearing this browser or deleting sources. Deleting the library revokes access codes but cannot remove copies others saved.</p>
    <button type="button" className="px-4 py-2 rounded-lg border border-error text-error" disabled={clearing}
      onClick={clearLibrary}>Delete Studio library</button>
    {notice && <p role="status">{notice}</p>}
  </div>;
}

export default SettingsPanel;
