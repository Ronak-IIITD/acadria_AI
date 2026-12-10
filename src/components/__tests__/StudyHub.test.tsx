import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import StudyHub from '../StudyHub';
import type { StudyFile } from '../../types';

const renderHub = (files: StudyFile[] = []) => {
    const onFilesAdded = vi.fn();
    const onOpenMaterial = vi.fn();

    render(
        <StudyHub
            files={files}
            onFilesAdded={onFilesAdded}
            onOpenMaterial={onOpenMaterial}
        />
    );

    return { onFilesAdded, onOpenMaterial };
};

describe('StudyHub', () => {
    it('renders the study hub heading', () => {
        renderHub();

        expect(
            screen.getByRole('heading', {
                name: 'What are you learning today?',
            })
        ).toBeInTheDocument();
    });

    it('renders an empty state when there are no materials', () => {
        renderHub();

        expect(
            screen.getByText('Add your first material')
        ).toBeInTheDocument();
    });

    it('opens the clicked material', async () => {
        const file: StudyFile = {
            id: 'doc-1',
            name: 'Lecture notes.pdf',
            type: 'PDF',
            size: 1024,
            content: '',
        };
        const { onOpenMaterial } = renderHub([file]);

        await userEvent.click(
            screen.getByRole('button', { name: 'Lecture notes.pdf' })
        );

        expect(onOpenMaterial).toHaveBeenCalledWith(file);
    });
});
