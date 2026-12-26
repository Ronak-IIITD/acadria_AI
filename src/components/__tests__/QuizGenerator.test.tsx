import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { QuizQuestion } from '../../domain/studyTypes';
import { attemptData, attemptDraft, type Attempt } from '../../services/library';
import QuizGenerator from '../QuizGenerator';
import QuizTaker from '../QuizTaker';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function setup() {
  const props = {
    documentTitle: 'Networks.pdf', onClose: vi.fn(), onGenerate: vi.fn(),
    onManual: vi.fn<(questions: QuizQuestion[]) => void>(),
  };
  return { ...props, ...render(<QuizGenerator {...props} />) };
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it('hands authored questions to practice and records misses against the selected source without AI', async () => {
  vi.stubGlobal('fetch', vi.fn());
  const { onManual, onGenerate, rerender } = setup();
  click('Write my own');
  fill('Question 1', '  Which protocol retransmits? ');
  fill('Answer 1', ' TCP ');
  fill('Explanation 1 (optional)', 'TCP retries lost segments.');
  click('Add question');
  fill('Question 2', 'Which protocol skips retransmission?');
  fill('Answer 2', 'UDP');
  click('Start practice');
  expect(onGenerate).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  const [questions] = onManual.mock.calls[0];
  const record = vi.fn(async (_attempt: Attempt) => {});
  rerender(<QuizTaker quiz={{ id: 'manual', documentId: 'net', userId: 'student', totalQuestions: questions.length, questions }}
    onRecord={record} onClose={vi.fn()} />);
  click('I don’t know');
  expect(screen.getByText('TCP retries lost segments.')).toBeVisible();
  click('Next Question');
  fill('Your answer', 'UDP');
  click('Submit Answer');
  click('Finish Quiz');
  await screen.findByText(/saved to progress/i);
  const source = { document_id: 'net', title: 'Networks.pdf', source_version: 'v2' };
  const draft = attemptDraft(source.title, [source], record.mock.calls[0][0]);
  expect(attemptData.parse(draft.data)).toMatchObject({
    score: 1, total: 2, missed: [{ question: 'Which protocol retransmits?', correctAnswer: 'TCP', sourceIndexes: [0] }],
  });
});

it('keeps AI settings and offers manual practice after generation fails', () => {
  const { rerender, onGenerate, onManual, onClose, documentTitle } = setup();
  const props = { onGenerate, onManual, onClose, documentTitle };
  click('10');
  click('Hard');
  click('Generate Quiz');
  expect(onGenerate).toHaveBeenCalledWith(10, 'hard');
  rerender(<QuizGenerator {...props} isLoading />);
  expect(screen.getByText('Write my own')).toBeDisabled();
  rerender(<QuizGenerator {...props} generationError="Daily limit reached." />);
  expect(screen.getByRole('alert')).toHaveTextContent('Daily limit reached.');
  click('Write my own');
  fill('Question 1', 'Protocol?');
  fill('Answer 1', '   ');
  expect(screen.getByText('Start practice')).toBeDisabled();
  fill('Answer 1', 'TCP');
  click('Add question');
  fill('Question 2', ' Protocol? ');
  fill('Answer 2', 'UDP');
  expect(screen.getByText('Start practice')).toBeDisabled();
  click('Remove question 2');
  click('Start practice');
  expect(onManual).toHaveBeenCalledWith([expect.objectContaining({ difficulty: 'hard', correctAnswer: 'TCP' })]);
  expect(onGenerate).toHaveBeenCalledTimes(1);
});
