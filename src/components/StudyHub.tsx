import { useEffect, useId, useRef, useState } from 'react';
import { SignOutButton, useUser } from '@clerk/react';
import { BookOpen, ChevronDown, Keyboard, LayoutGrid, List, LogOut, Play, Plus, Search, X } from 'lucide-react';
import type { StudyFile } from '../types';
import AIBookIcon from './icons/AIBookIcon';
import FileIcon from './FileIcon';
import FileUpload, { addTextSource } from './FileUpload';
import { canStudy, documentNotice } from '../lib/documentStatus';
import ThemeToggle from './ThemeToggle';
import StudySpaces, { type StudySpace } from './StudySpaces';
import { clearOnSignOut } from '../lib/studyStorage';
import SettingsPanel, { type SettingsSection } from './SettingsPanel';
import { request, type Item } from '../services/library';
import { dueCount, openTasks, type StudyDestination } from './StudyStudio';
import '../styles/study-hub-agenda.css';

type OpenStudio = (destination: StudyDestination) => void;

const sampleLecture = `Computer networks · Lecture 4: Reliable delivery

How does TCP know what arrived?
TCP numbers the bytes in a stream. The sender keeps a copy of the bytes it sends until the receiver acknowledges them. A cumulative acknowledgment (ACK) names the next byte the receiver expects. For example, ACK 1500 confirms that all bytes through 1499 arrived in order.

Why does TCP retransmit a segment?
If an acknowledgment does not arrive before the retransmission timeout expires, the sender retransmits the unacknowledged segment. TCP estimates the timeout from recent round-trip times and their variation. A timeout can occur because data was lost, an ACK was lost, or the network was unusually slow.

Worked example
Suppose bytes 1000 through 1499 reach the receiver, but ACK 1500 is lost. If no later acknowledgment covers those bytes before the timer expires, the sender sends them again. The receiver recognizes their sequence numbers, discards the duplicate bytes and sends another ACK. The application reads the data only once.

Check your understanding: If ACK 2000 arrives before the timer expires, does the sender still need to resend bytes 1000 through 1499? Explain using cumulative acknowledgments.`;

function SampleLecture({ onReady }: { onReady: (file: StudyFile) => void }) {
    const [adding, setAdding] = useState(false);
    const [indexing, setIndexing] = useState(false);
    const [error, setError] = useState('');
    const button = useRef<HTMLButtonElement>(null);
    async function add() {
        setAdding(true);
        setError('');
        try {
            const file = await addTextSource('Computer networks - Lecture 4 - Reliable delivery', sampleLecture);
            if (file.status === 'failed') throw new Error(documentNotice(file) || 'Could not index the lecture.');
            if (!canStudy(file)) {
                setIndexing(true);
                return;
            }
            if (button.current) onReady(file);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Could not add the sample lecture.');
            setAdding(false);
        }
    }
    if (indexing) return <p role="status">Sample lecture uploaded. Indexing in progress. Reload to check again.</p>;
    return <>
        <button className="hub-sample" ref={button} type="button" disabled={adding} onClick={add}>
            <BookOpen size={17} aria-hidden="true" />
            <span>{adding ? 'Adding sample lecture…' : error ? 'Retry sample lecture' :
                'Add sample lecture: Reliable delivery with TCP'}</span>
        </button>
        <span className="sr-only" role="status">{adding && 'Adding sample lecture…'}</span>
        {error && <p role="alert">{error}</p>}
    </>;
}

function Agenda({ open, paused }: { open: OpenStudio; paused: boolean }) {
    const [items, setItems] = useState<Item[]>();
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        if (paused) return;
        const job = new AbortController();
        setFailed(false);
        request<{ items: Item[] }>('library', 'GET', undefined, job.signal)
            .then(result => {
                if (!Array.isArray(result.items)) throw new Error('Missing saved work');
                if (!job.signal.aborted) setItems(result.items);
            })
            .catch(() => { if (!job.signal.aborted) setFailed(true); });
        return () => job.abort();
    }, [paused, retry]);

    const count = items?.reduce((total, entry) => total + dueCount(entry), 0);
    const next = items && openTasks(items)[0];
    const today = new Date().setHours(0, 0, 0, 0);
    return <section className="hub-agenda" aria-label="Study agenda" aria-live="polite">
        {failed ? <button onClick={() => setRetry(n => n + 1)}>Couldn’t load your agenda. Retry</button>
            : !items ? <span>Loading agenda…</span> : <>
                <button onClick={() => open('Review')}>{count
                    ? `Review ${count} ${count === 1 ? 'card' : 'cards'} due` : 'No cards due'}</button>
                <button onClick={() => open('Planner')}>{next?.date ? <>
                    {next.date.getTime() < today ? 'Overdue' : next.date.getTime() === today ? 'Due today' : 'Due'}
                    {' '}{next.date.toLocaleDateString()} · {next.entry.title}
                </> : next ? `Set a date · ${next.entry.title}` : 'Schedule a task'}</button>
            </>}
    </section>;
}

interface StudyHubProps {
    files: StudyFile[];
    resume?: { name: string; open: () => void };
    practice?: { name: string; open: () => void };
    recentIds?: string[];
    onStudio?: OpenStudio;
    studioOpen?: boolean;
    onSearch?: () => void;
    onShortcuts?: () => void;
    isLoading?: boolean;
    onFilesAdded: (files: StudyFile[]) => void;
    onOpenMaterial: (file: StudyFile) => void;
    onOpenSpace: (space: StudySpace) => void;
}

const formatSize = (size: number) => size < 1024 ? `${size} B`
    : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;

const formatRelativeDate = (iso?: string) => {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const now = new Date();
    const seconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
    if (seconds < 60) return 'Just now';
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
    const days = Math.floor(seconds / 86400);
    if (days < 7) return `${Math.max(1, days)}d ago`;
    return date.getFullYear() === now.getFullYear()
        ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
        : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

const createdAtValue = (file: StudyFile) => {
    const parsed = file.createdAt ? Date.parse(file.createdAt) : NaN;
    return Number.isNaN(parsed) ? 0 : parsed;
};

const StudyHub = ({
    files,
    resume,
    practice,
    recentIds = [],
    onStudio,
    studioOpen = false,
    onSearch,
    onShortcuts,
    isLoading = false,
    onFilesAdded,
    onOpenMaterial,
    onOpenSpace,
}: StudyHubProps) => {
    const { user } = useUser();
    const [query, setQuery] = useState('');
    const [fileType, setFileType] = useState('');
    const [sort, setSort] = useState('Newest');
    const [listView, setListView] = useState(false);
    const [accountOpen, setAccountOpen] = useState(false);
    const [settings, setSettings] = useState<SettingsSection | null>(null);
    const accountId = useId();
    const searchId = useId();
    const accountRef = useRef<HTMLDivElement>(null);
    const accountButtonRef = useRef<HTMLButtonElement>(null);
    const accountPanelRef = useRef<HTMLDivElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const uploadInputRef = useRef<HTMLInputElement>(null);
    const intakeRef = useRef<HTMLElement>(null);
    const email = user?.primaryEmailAddress?.emailAddress || user?.emailAddresses[0]?.emailAddress;
    const name = user?.fullName || user?.firstName || email?.split('@')[0] || 'Your account';
    const orderedFiles = [...files].sort((a, b) => createdAtValue(b) - createdAtValue(a));
    const types = [...new Set(files.map(file => file.type))].sort();
    const search = query.trim().toLowerCase();
    const filteredFiles = orderedFiles.filter(file =>
        (!fileType || file.type === fileType) && file.name.toLowerCase().includes(search));
    const materials = [...filteredFiles];
    const recentOrder = new Map(recentIds.map((id, index) => [id, index]));
    const recentFiles = [...filteredFiles].sort((a, b) =>
        (recentOrder.get(a.id) ?? Infinity) - (recentOrder.get(b.id) ?? Infinity));
    if (sort === 'Name') materials.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (sort === 'Largest') materials.sort((a, b) => b.size - a.size);
    const hasQuery = Boolean(search || fileType);
    const isEmpty = files.length === 0 && !isLoading;

    useEffect(() => {
        if (!accountOpen) return;
        accountPanelRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
        const closeOutside = (event: Event) => {
            if (!accountRef.current?.contains(event.target as Node)) setAccountOpen(false);
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            setAccountOpen(false);
            accountButtonRef.current?.focus();
        };
        document.addEventListener('pointerdown', closeOutside);
        document.addEventListener('focusin', closeOutside);
        document.addEventListener('keydown', closeOnEscape);
        return () => {
            document.removeEventListener('pointerdown', closeOutside);
            document.removeEventListener('focusin', closeOutside);
            document.removeEventListener('keydown', closeOnEscape);
        };
    }, [accountOpen]);

    const addContent = () => {
        if (uploadInputRef.current) uploadInputRef.current.click();
        else {
            intakeRef.current?.scrollIntoView({ block: 'nearest' });
            intakeRef.current?.focus();
        }
    };

    const clearSearch = () => {
        setQuery('');
        searchRef.current?.focus();
    };

    const addFiles = (added: StudyFile[]) => {
        setQuery('');
        setFileType('');
        setSort('Newest');
        onFilesAdded(added);
    };

    return (
        <div className="study-hub">
            <a className="study-hub-skip" href="#study-hub-main">Skip to materials</a>
            <aside className="study-hub-sidebar" aria-label="Your study library">
                <div className="study-hub-brand">
                    <AIBookIcon className="h-10 w-10" title="" />
                    <span>Acadira <span className="text-accent">AI</span></span>
                </div>
                <button type="button" className="study-hub-add" onClick={addContent}>
                    <Plus size={18} aria-hidden="true" /> Add content
                </button>
                <div className="study-hub-search">
                    <label htmlFor={searchId} className="sr-only">Search materials</label>
                    <Search size={17} aria-hidden="true" />
                    <input id={searchId} ref={searchRef} type="search" placeholder="Search materials"
                        value={query} onChange={event => setQuery(event.target.value)} />
                    {query && <button type="button" aria-label="Clear search" onClick={clearSearch}>
                        <X size={16} aria-hidden="true" />
                    </button>}
                </div>
                {onStudio && <nav className="hub-destinations" aria-label="Study navigation">
                    <button aria-current="page" onClick={() => {
                        setQuery('');
                        setFileType('');
                        const main = document.getElementById('study-hub-main');
                        if (main) { main.scrollTop = 0; main.focus(); }
                    }}>Home</button>
                    {(['Library', 'Review', 'Planner', 'Progress'] as const).map(name =>
                        <button key={name} onClick={() => onStudio(name)}>{name}</button>)}
                </nav>}
                <nav className="study-hub-recents" aria-labelledby="study-hub-recents-heading">
                    <h2 id="study-hub-recents-heading">Recents</h2>
                    <ul>
                        {recentFiles.map(file => (
                            <li key={file.id}>
                                <button type="button" onClick={() => onOpenMaterial(file)} title={file.name}
                                    aria-label={`Open recent material: ${file.name}`}>
                                    <span aria-hidden="true"><FileIcon type={file.type} className="h-5 w-5" /></span>
                                    <span className="truncate">{file.name}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                    {!filteredFiles.length && <p>{isLoading ? 'Loading materials…' : hasQuery
                        ? 'No matching materials.' : 'Your materials will appear here.'}</p>}
                </nav>
                <div className="study-hub-account" ref={accountRef}>
                    <button type="button" className="study-hub-account-button" ref={accountButtonRef}
                        aria-label={`Account options for ${name}`} aria-expanded={accountOpen}
                        aria-controls={accountId} onClick={() => setAccountOpen(open => !open)}>
                        <span className="study-hub-avatar" aria-hidden="true">
                            {name === 'Your account' ? 'A' : name[0].toUpperCase()}
                        </span>
                        <span className="study-hub-account-name">
                            <strong>{name}</strong><span>{email || 'Account'}</span>
                        </span>
                        <ChevronDown size={16} aria-hidden="true" />
                    </button>
                    {accountOpen && <div id={accountId} ref={accountPanelRef}
                        className="study-hub-account-panel" role="region" aria-label="Account options">
                        <div className="study-hub-account-identity">
                            <strong>{name}</strong>{email && <span>{email}</span>}
                        </div>
                        <div className="study-hub-theme"><span>Appearance</span><ThemeToggle /></div>
                        <button type="button" className="study-hub-signout" onClick={() => {
                            setAccountOpen(false);
                            setSettings('account');
                        }}>Settings</button>
                        <SignOutButton signOutOptions={{ redirectUrl: '/' }}>
                            <button type="button" className="study-hub-signout" onClick={() => {
                                clearOnSignOut(user?.id);
                                setAccountOpen(false);
                            }}>
                                <LogOut size={17} aria-hidden="true" /> Sign out
                            </button>
                        </SignOutButton>
                    </div>}
                </div>
            </aside>

            <main id="study-hub-main" className="study-hub-main" tabIndex={-1}>
                <div className="study-hub-content">
                    <header className="study-hub-heading">
                        <div>
                            <p>{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
                            <h1>{files.length && user?.firstName ? `Welcome back, ${user.firstName}.` : 'What are you learning today?'}</h1>
                            {onStudio && <button className="study-resume" onClick={() => onStudio('Library')}>
                                <BookOpen size={17} aria-hidden="true" />Study Studio
                            </button>}
                            {onSearch && <button type="button" className="study-resume" aria-keyshortcuts="Control+K Meta+K" onClick={onSearch}>
                                <Search size={17} aria-hidden="true" />Search and commands
                            </button>}
                            {onShortcuts && <button type="button" className="study-resume" onClick={onShortcuts}>
                                <Keyboard size={17} aria-hidden="true" />Keyboard shortcuts
                            </button>}
                            {resume && <button className="study-resume" onClick={resume.open}>
                                <BookOpen size={17} aria-hidden="true" />Continue reading <span className="truncate">{resume.name}</span>
                            </button>}
                            {practice && <button type="button" className="study-resume" onClick={practice.open}>
                                <Play size={17} aria-hidden="true" />Resume practice <span className="truncate">{practice.name}</span>
                            </button>}
                        </div>
                        <img src="/images/reading-nook.svg" width="320" height="156" alt="" />
                    </header>
                    {onStudio && user?.id && <Agenda key={user.id} open={onStudio} paused={studioOpen} />}

                    <section ref={intakeRef} tabIndex={-1} aria-label="Add study material"
                        className={`study-hub-intake${isEmpty ? ' is-empty' : ''}`}>
                        {isEmpty && <div className="study-hub-empty-intro">
                            <h2>Add your first material</h2>
                            <p>Upload notes, a reading or a set of slides to start studying.</p>
                            {user?.id && <SampleLecture key={user.id} onReady={file => {
                                addFiles([file]);
                                onOpenMaterial(file);
                            }} />}
                        </div>}
                        <FileUpload onFilesAdded={addFiles} inputRef={uploadInputRef} label="Choose files" />
                    </section>

                    {user?.id && !isLoading && <StudySpaces key={user.id} owner={user.id}
                        files={orderedFiles} onOpen={onOpenSpace} search={search} />}
                    {(!isEmpty || hasQuery) && <section className="study-hub-materials"
                        aria-labelledby="study-hub-materials-heading" aria-busy={isLoading}>
                        <div className="study-hub-toolbar">
                          <div className="study-hub-materials-heading">
                            <h2 id="study-hub-materials-heading">{hasQuery ? 'Search results' :
                                sort === 'Newest' ? 'Recent materials' : 'Your materials'}</h2>
                            <span role="status">{isLoading ? 'Loading your materials…' :
                                `${filteredFiles.length} material${filteredFiles.length === 1 ? '' : 's'}${hasQuery ? ' found' : ''}`}</span>
                          </div>
                          {files.length > 0 && <div className="study-hub-controls">
                            {types.length > 1 && <select aria-label="File type" value={fileType}
                                onChange={event => setFileType(event.target.value)}>
                                <option value="">All types</option>
                                {types.map(type => <option key={type}>{type}</option>)}
                            </select>}
                            <select aria-label="Sort materials" value={sort} onChange={event => setSort(event.target.value)}>
                                <option>Newest</option><option>Name</option><option>Largest</option>
                            </select>
                            <div role="group" aria-label="Material layout">
                                <button type="button" aria-label="Grid view" aria-pressed={!listView}
                                    title="Grid view" onClick={() => setListView(false)}><LayoutGrid size={17} /></button>
                                <button type="button" aria-label="List view" aria-pressed={listView}
                                    title="List view" onClick={() => setListView(true)}><List size={18} /></button>
                            </div>
                          </div>}
                        </div>
                        {isLoading && !files.length ? (
                            <div className="study-hub-material-list" aria-hidden="true">
                                {[0, 1, 2].map(index => <div className="study-hub-skeleton" key={index}>
                                    <div /><span /><span />
                                </div>)}
                            </div>
                        ) : filteredFiles.length ? (
                            <ul className={`study-hub-material-list${listView ? ' is-list' : ''}`}>
                                {materials.map(file => {
                                    const createdLabel = formatRelativeDate(file.createdAt);
                                    return (
                                        <li key={file.id}>
                                            <button type="button" className="study-hub-material"
                                                aria-label={`Open ${file.name}`} title={file.name}
                                                onClick={() => onOpenMaterial(file)}>
                                                <span className="study-hub-cover" data-type={file.type} aria-hidden="true">
                                                    <FileIcon type={file.type} className="h-7 w-7" />
                                                    <span>{file.type}</span>
                                                </span>
                                                <span className="study-hub-material-info">
                                                    <strong>{file.name}</strong>
                                                    <span className="study-hub-material-meta">
                                                        <span className="study-hub-material-facts">
                                                            <span>{file.type}</span>
                                                            <span>{formatSize(file.size)}</span>
                                                        </span>
                                                        {createdLabel && <time dateTime={file.createdAt}>{createdLabel}</time>}
                                                    </span>
                                                </span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        ) : (
                            <div className="study-hub-no-results">
                                <Search size={28} aria-hidden="true" />
                                <h3>No materials found</h3>
                                <p>{fileType ? 'Try another file type or filename.' : 'Try another filename, or clear your search.'}</p>
                                <button type="button" onClick={() => { setFileType(''); clearSearch(); }}>
                                    {fileType ? 'Clear filters' : 'Clear search'}
                                </button>
                            </div>
                        )}
                    </section>}
                </div>
            </main>
            {settings && <SettingsPanel isOpen activeSection={settings} onNavigate={setSettings}
                onClose={() => { setSettings(null); accountButtonRef.current?.focus(); }} />}
        </div>
    );
};

export default StudyHub;
