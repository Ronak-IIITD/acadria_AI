import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import StudyHub from '../StudyHub';

const props = {
    files: [],
    onFilesAdded: vi.fn(),
    onOpenMaterial: vi.fn(),
};

// Every test generally follows the Arrange, Act, Assert pattern.

// Arrange
// Prepare the props and mock functions.


// Act
// Render StudyHub with those props.


// Assert
// Check that the expected heading exists.

describe('StudyHub', () => {
    it('renders the study hub heading', () => {
        // arrange
        const props = {
            files: [],
            onFilesAdded: vi.fn(),
            onOpenMaterial: vi.fn(),
        };

        // act
        render(<StudyHub {...props} />);

        // assert
        expect(
            screen.getByRole('heading', {
                name: 'What are you learning today?',
            })
        ).toBeInTheDocument();
    });

    it('renders an empty state when there are no materials', () => {
        // arrange
        const props = {
            files: [],
            onFilesAdded: vi.fn(),
            onOpenMaterial: vi.fn(),
        };

        // act
        render(<StudyHub {...props} />);

        // assert
        expect(
            screen.getByText('Add your first material')
        ).toBeInTheDocument();
    });
});