import { cloneElement, type ReactElement } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StudyHub from '../StudyHub';
import { ThemeProvider } from '../../contexts/ThemeContext';
import { uploadDocumentsToBackend } from '../../services/uploadService';
import type { StudyFile } from '../../types';

const clerk = vi.hoisted(() => ({
    user: null as {
        id: string;
        fullName: string | null;
        firstName: string | null;
        primaryEmailAddress: { emailAddress: string } | null;
        emailAddresses: { emailAddress: string }[];
    } | null,
    signOut: vi.fn(),
}));

vi.mock('@clerk/react', () => ({
    useUser: () => ({ user: clerk.user }),
    SignOutButton: ({ children, signOutOptions }: {
        children: ReactElement<{ onClick: () => void }>;
        signOutOptions: { redirectUrl: string };
    }) => cloneElement(children, { onClick: () => {
        children.props.onClick();
        clerk.signOut(signOutOptions);
    } }),
}));
vi.mock('../../services/uploadService', () => ({ uploadDocumentsToBackend: vi.fn() }));

const material = (overrides: Partial<StudyFile> = {}): StudyFile => ({
    id: 'doc-1', name: 'Lecture notes.pdf', type: 'PDF', size: 1024, content: '', ...overrides,
});

const renderHub = (files: StudyFile[] = [], isLoading = false) => {
    const onFilesAdded = vi.fn();
    const onOpenMaterial = vi.fn();
    const onOpenSpace = vi.fn();
    const { unmount } = render(<ThemeProvider>
        <StudyHub files={files} isLoading={isLoading}
            onOpenSpace={onOpenSpace}
            onFilesAdded={onFilesAdded} onOpenMaterial={onOpenMaterial} />
    </ThemeProvider>);
    return { onFilesAdded, onOpenMaterial, onOpenSpace, unmount };
};

beforeEach(() => {
    vi.clearAllMocks();
    clerk.user = null;
});

describe('StudyHub', () => {
    afterEach(() => {
        vi.mocked(localStorage.getItem).mockReset();
        vi.mocked(localStorage.setItem).mockReset();
    });
    it('restores saved spaces for their owner only and counts only available documents', async () => {
        const storage = new Map<string, string>();
        vi.mocked(localStorage.getItem).mockImplementation(key => storage.get(key) ?? null);
        vi.mocked(localStorage.setItem).mockImplementation((key, value) => { storage.set(key, value); });
        clerk.user = { id: 'one', firstName: 'A', fullName: null, emailAddresses: [], primaryEmailAddress: null };
        const files = [material(), material({ id: '2', name: 'Second.pdf' }), material({ id: '3', name: 'Other.pdf' })];
        const first = renderHub(files);
        await userEvent.click(screen.getByText('New space'));
        await userEvent.type(screen.getByLabelText('Space name'), 'Optics');
        await userEvent.click(screen.getByLabelText('Lecture notes.pdf'));
        await userEvent.click(screen.getByLabelText('Second.pdf'));
        await userEvent.click(screen.getByText('Save space'));
        first.unmount();
        clerk.user.id = 'two';
        const other = renderHub(files);
        expect(screen.queryByText('Optics')).toBeNull();
        other.unmount();
        clerk.user.id = 'one';
        const restored = renderHub(files.slice(1));
        await userEvent.click(screen.getByText('Optics'));
        expect(screen.getByText('1 source')).toBeVisible();
        expect(restored.onOpenSpace).toHaveBeenCalledWith(expect.objectContaining({ name: 'Optics' }));
        await userEvent.click(screen.getByRole('button', { name: 'Edit Optics' }));
        await userEvent.click(screen.getByText('Delete space'));
        await userEvent.click(screen.getByText('Confirm deletion'));
        expect(screen.queryByText('Optics')).toBeNull();
        expect(screen.getByRole('button', { name: 'Open Second.pdf' })).toBeEnabled();
    });
    it('combines type, filename and natural sorting in list view without reordering recents', async () => {
        const second = material({ id: '2', name: 'Week 2.pdf' });
        const { onOpenMaterial } = renderHub([
            material({ name: 'Week 10.pdf' }), second,
            material({ id: '3', name: 'Week 1.txt', type: 'TXT' }),
            material({ id: '4', name: 'Exam.pdf' }),
        ]);
        await userEvent.selectOptions(screen.getByLabelText('File type'), 'PDF');
        await userEvent.selectOptions(screen.getByLabelText('Sort materials'), 'Name');
        await userEvent.type(screen.getByRole('searchbox'), 'week');
        await userEvent.click(screen.getByRole('button', { name: 'List view' }));
        const results = within(screen.getByRole('main')).getAllByRole('button', { name: /^Open / });
        expect(results.map(button => button.getAttribute('aria-label'))).toEqual(['Open Week 2.pdf', 'Open Week 10.pdf']);
        expect(screen.getAllByRole('button', { name: /Open recent/ })[0]).toHaveTextContent('Week 10');
        await userEvent.click(results[0]);
        expect(onOpenMaterial).toHaveBeenCalledWith(second);
    });
    it('shows a designed empty intake without fake materials or controls', () => {
        renderHub();
        expect(screen.getByRole('heading', { name: 'What are you learning today?' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Add your first material' })).toBeInTheDocument();
        expect(screen.getByLabelText('Choose files')).toHaveAttribute('accept', '.pdf,.txt,.docx,.md,.rtf,.pptx');
        expect(screen.queryByText(/New space|History|View all|Upgrade/)).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Account options for Your account' })).toBeInTheDocument();
    });

    it('opens a material from the grid and real sidebar recents', async () => {
        const file = material();
        const { onOpenMaterial } = renderHub([file]);
        await userEvent.click(screen.getByRole('button', { name: `Open ${file.name}` }));
        await userEvent.click(screen.getByRole('button', { name: `Open recent material: ${file.name}` }));
        expect(onOpenMaterial).toHaveBeenCalledTimes(2);
        expect(onOpenMaterial).toHaveBeenLastCalledWith(file);
        expect(screen.getByText('1.0 KB')).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('1 material');
    });

    it('filters filenames case-insensitively in the grid and recents', async () => {
        renderHub([material(), material({ id: 'doc-2', name: 'Biology slides.pptx', type: 'PPTX' })]);
        await userEvent.type(screen.getByRole('searchbox', { name: 'Search materials' }), '  BIOLOGY');
        expect(screen.queryByRole('button', { name: 'Open Lecture notes.pdf' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Open recent material: Lecture notes.pdf' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Open Biology slides.pptx' })).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('1 material found');
    });

    it('clears an unmatched search and returns focus to search', async () => {
        renderHub([material()]);
        await userEvent.type(screen.getByRole('searchbox'), 'not-a-filename');
        expect(screen.getByRole('heading', { name: 'No materials found' })).toBeInTheDocument();
        const results = screen.getByRole('heading', { name: 'Search results' }).closest('section')!;
        await userEvent.click(within(results).getByRole('button', { name: 'Clear search' }));
        expect(screen.getByRole('searchbox')).toHaveValue('');
        expect(screen.getByRole('searchbox')).toHaveFocus();
        expect(screen.getByRole('button', { name: 'Open Lecture notes.pdf' })).toBeInTheDocument();
    });

    it('sorts by real creation time and shows relative dates on cards', () => {
        const older = material({ id: 'older', name: 'Older notes.pdf',
            createdAt: new Date(Date.now() - 3 * 86400000).toISOString() });
        const newer = material({ id: 'newer', name: 'Newer notes.pdf', createdAt: new Date().toISOString() });
        renderHub([older, newer]);
        const results = screen.getByRole('heading', { name: 'Recent materials' }).closest('section')!;
        expect(within(results).getAllByRole('button', { name: /^Open / }).map(card => card.getAttribute('aria-label')))
            .toEqual(['Open Newer notes.pdf', 'Open Older notes.pdf']);
        expect(within(results).getByText('Just now')).toBeInTheDocument();
        expect(within(results).getByText('3d ago')).toBeInTheDocument();
    });

    it('keeps long filenames and all real file types accessible', () => {
        const files = (['PDF', 'TXT', 'DOCX', 'MD', 'RTF', 'PPTX'] as const).map((type, index) =>
            material({ id: `doc-${index}`, name: `${'UnbrokenFilename'.repeat(20)}.${type.toLowerCase()}`, type,
                size: index === 0 ? 0 : index === 1 ? 2 * 1024 * 1024 : 512 }));
        renderHub(files);
        files.forEach(file => {
            expect(screen.getByRole('button', { name: `Open ${file.name}` })).toHaveAttribute('title', file.name);
        });
        expect(screen.getByText('0 B')).toBeInTheDocument();
        expect(screen.getByText('2.0 MB')).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('6 materials');
    });

    it('shows skeletons with an announced loading state instead of the empty state', () => {
        renderHub([], true);
        expect(screen.getByRole('status')).toHaveTextContent('Loading your materials…');
        expect(screen.getByRole('heading', { name: 'Recent materials' }).closest('section')).toHaveAttribute('aria-busy', 'true');
        expect(document.querySelectorAll('.study-hub-skeleton')).toHaveLength(3);
        expect(screen.queryByText('Add your first material')).not.toBeInTheDocument();
    });

    it('starts the existing picker from Add content and passes indexed uploads to Dashboard', async () => {
        vi.mocked(uploadDocumentsToBackend).mockResolvedValue({
            documents: [{ filename: 'notes.txt', document_id: 'indexed-id', status: 'success' }],
            successful: 1, failed: 0, total: 1, batch_id: 'batch',
        });
        const { onFilesAdded } = renderHub();
        const input = screen.getByLabelText('Choose files') as HTMLInputElement;
        const openPicker = vi.spyOn(input, 'click');
        await userEvent.click(screen.getByRole('button', { name: 'Add content' }));
        expect(openPicker).toHaveBeenCalledOnce();
        await userEvent.upload(input, new File(['notes'], 'notes.txt', { type: 'text/plain' }));
        await waitFor(() => expect(onFilesAdded).toHaveBeenCalledWith([
            expect.objectContaining({ id: 'indexed-id', name: 'notes.txt', type: 'TXT', size: 5 }),
        ]));
    });

    it('supports account theme switching, Escape, outside click and keyboard dismissal', async () => {
        renderHub();
        const account = screen.getByRole('button', { name: 'Account options for Your account' });
        await userEvent.click(account);
        const theme = screen.getByRole('button', { name: 'Switch to dark mode' });
        expect(theme).toHaveFocus();
        await userEvent.click(theme);
        expect(document.documentElement).toHaveClass('dark');
        expect(screen.getByRole('button', { name: 'Switch to light mode' })).toBeInTheDocument();
        await userEvent.keyboard('{Escape}');
        expect(account).toHaveFocus();
        expect(account).toHaveAttribute('aria-expanded', 'false');
        await userEvent.click(account);
        await userEvent.click(screen.getByRole('heading', { level: 1 }));
        expect(screen.queryByRole('region', { name: 'Account options' })).not.toBeInTheDocument();
        await userEvent.click(account);
        await userEvent.tab();
        expect(screen.getByRole('button', { name: 'Settings' })).toHaveFocus();
        await userEvent.tab();
        expect(screen.getByRole('button', { name: 'Sign out' })).toHaveFocus();
        await userEvent.tab();
        expect(account).toHaveAttribute('aria-expanded', 'false');
    });

    it('uses Clerk identity and signs out explicitly with the existing redirect and cleanup', async () => {
        clerk.user = { id: 'user_ada', fullName: 'Ada Learner', firstName: 'Ada',
            primaryEmailAddress: { emailAddress: 'ada@example.test' },
            emailAddresses: [{ emailAddress: 'ada@example.test' }] };
        renderHub();
        await userEvent.click(screen.getByRole('button', { name: 'Account options for Ada Learner' }));
        expect(within(screen.getByRole('region', { name: 'Account options' })).getByText('ada@example.test')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
        expect(clerk.signOut).toHaveBeenCalledWith({ redirectUrl: '/' });
        expect(localStorage.removeItem).toHaveBeenCalledWith('chatHistory:user_ada');
        expect(localStorage.removeItem).toHaveBeenCalledWith('chatHistory');
    });
});
