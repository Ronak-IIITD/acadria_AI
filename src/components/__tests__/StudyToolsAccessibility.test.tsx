import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import Flashcard from '../Flashcard';
import FlashcardDeck from '../FlashcardDeck';
import FlashcardGenerator from '../FlashcardGenerator';
import QuizGenerator from '../QuizGenerator';
import QuizTaker from '../QuizTaker';
import SummaryViewer from '../SummaryViewer';
import KeyTakeawaysPanel from '../KeyTakeawaysPanel';
import SettingsPanel from '../SettingsPanel';
import ContextPanel from '../ContextPanel';
import type { Flashcard as Card, Quiz, Summary } from '@/domain/studyTypes';

const card = (id: string): Card => ({
  id, front: `Question ${id}`, back: `Answer ${id}`, difficulty: 0, interval: 0,
  repetitions: 0, easeFactor: 2.5, nextReviewDate: new Date(0), created: new Date(0),
  documentId: 'source',
});
const quiz: Quiz = {
  id: 'quiz', documentId: 'source', userId: 'fixture', totalQuestions: 1,
  questions: [{ id: 'question', question: 'A question?', options: ['Yes', 'No'],
    correctAnswer: 'Yes', explanation: 'Because.', difficulty: 'easy', type: 'multiple-choice' }],
};
const summary: Summary = {
  id: 'summary', documentId: 'source', mode: 'bullets', content: '- First\n- Second',
  generatedAt: new Date(0),
};

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it.each([
  ['Generate flashcards', (onClose: () => void) => <FlashcardGenerator documentId="source" documentContent="" documentTitle="Notes" onGenerate={vi.fn()} onClose={onClose} />],
  ['Generate quiz', (onClose: () => void) => <QuizGenerator documentTitle="Notes" onGenerate={vi.fn()} onClose={onClose} />],
  ['Practice quiz', (onClose: () => void) => <QuizTaker quiz={quiz} onComplete={vi.fn()} onClose={onClose} />],
  ['Document summary', (onClose: () => void) => <SummaryViewer summary={summary} documentTitle="Notes" onClose={onClose} />],
  ['Key takeaways', (onClose: () => void) => <KeyTakeawaysPanel takeaways={['First']} documentTitle="Notes" onClose={onClose} />],
  ['Flashcard study session', (onClose: () => void) => <FlashcardDeck cards={[card('a')]} onUpdateCard={vi.fn()} onClose={onClose} />],
  ['Settings', (onClose: () => void) => <SettingsPanel isOpen activeSection="account" onNavigate={vi.fn()} onClose={onClose} />],
] as const)('opens %s as a native modal and forwards Escape cancellation', (name, element) => {
  const onClose = vi.fn();
  const { unmount } = render(element(onClose));
  const dialog = screen.getByRole('dialog', { name });
  expect(dialog).toBeInstanceOf(HTMLDialogElement);
  expect(dialog).toHaveAttribute('open');
  const cancel = new Event('cancel', { cancelable: true });
  fireEvent(dialog, cancel);
  expect(cancel.defaultPrevented).toBe(true);
  expect(onClose).toHaveBeenCalledOnce();
  unmount();
  expect(dialog).not.toHaveAttribute('open');
});

it('associates generator inputs with their visible labels', () => {
  const { unmount } = render(<FlashcardGenerator documentId="source" documentContent="" documentTitle="Notes" onGenerate={vi.fn()} onClose={vi.fn()} />);
  expect(screen.getByLabelText('Or enter custom count')).toHaveAttribute('type', 'number');
  expect(screen.getByRole('group', { name: 'Number of flashcards' })).toBeInTheDocument();
  unmount();
  render(<QuizGenerator documentTitle="Notes" onGenerate={vi.fn()} onClose={vi.fn()} />);
  expect(screen.getByLabelText('Number of Questions')).toHaveAttribute('type', 'range');
  expect(screen.getByRole('group', { name: 'Difficulty Level' })).toBeInTheDocument();
});

it('names the settings controls and Level Up switch', () => {
  const { unmount } = render(<SettingsPanel isOpen activeSection="personalization" onNavigate={vi.fn()} onClose={vi.fn()} />);
  expect(screen.getByRole('combobox', { name: 'Theme' })).toBeInTheDocument();
  expect(screen.getAllByRole('combobox')).toHaveLength(1);
  unmount();
  const onToggleLevelUp = vi.fn();
  render(<ContextPanel files={[]} selectedFileIds={new Set()} levelUpEnabled={false} onToggleLevelUp={onToggleLevelUp} />);
  fireEvent.click(screen.getByRole('switch', { name: 'Level Up+' }));
  expect(onToggleLevelUp).toHaveBeenCalledWith(true);
});

it('reveals a flashcard with a native keyboard button', async () => {
  const onToggleAnswer = vi.fn();
  render(<Flashcard card={card('a')} showAnswer={false} onToggleAnswer={onToggleAnswer} onRate={vi.fn()} />);
  const reveal = screen.getByRole('button', { name: /reveal answer/i });
  reveal.focus();
  await userEvent.keyboard('{Enter}');
  expect(onToggleAnswer).toHaveBeenCalledOnce();
});

it('keeps one stable session queue and applies keyboard ratings before advancing', () => {
  const a = card('a');
  const b = card('b');
  const onUpdateCard = vi.fn();
  const props = { onUpdateCard, onClose: vi.fn() };
  const { rerender } = render(<FlashcardDeck {...props} cards={[a, b]} />);
  expect(screen.getByText('Card 1 of 2')).toBeInTheDocument();
  fireEvent.keyDown(window, { key: 'ArrowUp' });
  fireEvent.keyDown(window, { key: '5' });
  expect(onUpdateCard).toHaveBeenCalledWith(expect.objectContaining({ id: 'a', repetitions: 1, difficulty: 5 }));
  rerender(<FlashcardDeck {...props} cards={[onUpdateCard.mock.calls[0][0], b]} />);
  expect(screen.getByText('Card 2 of 2')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reveal answer: Question b' })).toBeVisible();
  fireEvent.keyDown(window, { key: 'ArrowUp' });
  fireEvent.keyDown(window, { key: '4' });
  expect(screen.getByRole('dialog', { name: 'Study session complete' })).toHaveAttribute('open');
  fireEvent.click(screen.getByRole('button', { name: 'Study Again' }));
  expect(screen.getByRole('dialog', { name: 'Flashcard study session' })).toHaveAttribute('open');
});

it('does not intercept Enter on the focused close button', async () => {
  const onClose = vi.fn();
  render(<FlashcardDeck cards={[card('a')]} onUpdateCard={vi.fn()} onClose={onClose} />);
  screen.getByRole('button', { name: 'Close study session' }).focus();
  await userEvent.keyboard('{Enter}');
  expect(onClose).toHaveBeenCalledOnce();
});

it('persists card ratings immediately without another callback after unmount', () => {
  vi.useFakeTimers();
  const onRate = vi.fn();
  const { unmount } = render(<Flashcard card={card('a')} showAnswer onToggleAnswer={vi.fn()} onRate={onRate} />);
  fireEvent.click(screen.getByRole('button', { name: 'Perfect' }));
  expect(onRate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'a', repetitions: 1, difficulty: 5 }), 5);
  expect(vi.getTimerCount()).toBe(0);
  unmount();
  act(() => vi.runAllTimers());
  expect(onRate).toHaveBeenCalledOnce();
});

it.each(['navigate', 'close'] as const)('keeps a chosen rating when the user immediately %ss the deck', action => {
  vi.useFakeTimers();
  const onUpdateCard = vi.fn();
  const onClose = vi.fn();
  const { unmount } = render(<FlashcardDeck cards={[card('a'), card('b')]} onUpdateCard={onUpdateCard} onClose={onClose} />);
  fireEvent.click(screen.getByRole('button', { name: 'Reveal answer: Question a' }));
  fireEvent.click(screen.getByRole('button', { name: 'Perfect' }));
  if (action === 'navigate') {
    fireEvent.keyDown(window, { key: 'ArrowDown' });
  } else {
    fireEvent.click(screen.getByRole('button', { name: 'Close study session' }));
    expect(onClose).toHaveBeenCalledOnce();
  }
  unmount();
  expect(onUpdateCard).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'a', repetitions: 1, difficulty: 5 }));
  expect(vi.getTimerCount()).toBe(0);
  act(() => vi.runAllTimers());
  expect(onUpdateCard).toHaveBeenCalledOnce();
});

it.each(['multiple-choice', 'true-false'] as const)('preserves %s answer feedback and completion', type => {
  const onComplete = vi.fn();
  const question = { ...quiz.questions[0], type, correctAnswer: type === 'true-false' ? 'True' : 'Yes' };
  render(<QuizTaker quiz={{ ...quiz, questions: [question] }} onClose={vi.fn()} onComplete={onComplete} />);
  fireEvent.click(screen.getByRole('button', { name: question.correctAnswer }));
  expect(screen.getByText('Correct!')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Finish Quiz' }));
  expect(onComplete).toHaveBeenCalledWith(1, 1);
  expect(screen.getByRole('dialog', { name: 'Quiz results' })).toHaveAttribute('open');
});

it('records an unknown answer separately and offers it for review', async () => {
  const onRecord = vi.fn().mockResolvedValue(undefined);
  render(<QuizTaker quiz={quiz} onClose={vi.fn()} onRecord={onRecord} />);
  fireEvent.click(screen.getByRole('button', { name: 'I don’t know' }));
  expect(screen.getByText('Marked for review')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Finish Quiz' }));
  expect(onRecord).toHaveBeenCalledWith(expect.objectContaining({ unknown: 1, missed: quiz.questions, score: 0 }));
  expect(screen.getByText('1 marked unknown')).toBeVisible();
  expect(await screen.findByText('Saved to progress')).toBeVisible();
});

it('lets a learner edit a short answer before submitting it for grading', async () => {
  const onComplete = vi.fn();
  const question = { ...quiz.questions[0], type: 'short-answer' as const, options: undefined, correctAnswer: '3.20 g' };
  render(<QuizTaker quiz={{ ...quiz, questions: [question] }} onClose={vi.fn()} onComplete={onComplete} />);
  const answer = screen.getByRole('textbox', { name: 'Your answer' });
  await userEvent.type(answer, '  ');
  expect(screen.getByRole('button', { name: 'Submit Answer' })).toBeDisabled();
  await userEvent.type(answer, '3.21{Backspace}0 g ');
  expect(answer).toHaveValue('  3.20 g ');
  expect(screen.getByText('0 answered')).toBeVisible();
  expect(screen.queryByText(question.explanation)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Finish Quiz' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Submit Answer' }));
  expect(answer).toBeDisabled();
  expect(screen.getByText('Correct!')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Finish Quiz' }));
  expect(onComplete).toHaveBeenCalledExactlyOnceWith(1, 1);
});

it('freezes results and lets learners retry missed questions or restart the full quiz', () => {
  vi.useFakeTimers();
  const onComplete = vi.fn();
  const questions = [quiz.questions[0], { ...quiz.questions[0], id: 'second', question: 'Second?' }];
  render(<QuizTaker quiz={{ ...quiz, questions, totalQuestions: 2 }} onClose={vi.fn()} onComplete={onComplete} />);
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  act(() => vi.advanceTimersByTime(3000));
  click('Yes');
  click('Next Question');
  click('No');
  click('Finish Quiz');
  expect(onComplete).toHaveBeenLastCalledWith(1, 2);
  act(() => vi.advanceTimersByTime(4000));
  expect(screen.getByText('0:03')).toBeVisible();
  click('Retry missed (1)');
  expect(screen.getByText('0:00')).toBeVisible();
  expect(screen.getByText('Second?')).toBeVisible();
  expect(screen.getByText('Question 1 of 1')).toBeVisible();
  click('Yes');
  click('Finish Quiz');
  expect(onComplete).toHaveBeenLastCalledWith(1, 1);
  expect(screen.queryByText(/Retry missed/)).not.toBeInTheDocument();
  click('Retry Quiz');
  expect(screen.getByText('Question 1 of 2')).toBeVisible();
  expect(screen.getByText('0 answered')).toBeVisible();
});

it('grades a blank only on submission, preserves case and clears the missed response for retry', async () => {
  const q = { ...quiz.questions[0], type: 'fill-in-the-blank' as const, options: undefined,
    question: 'Power is ___.', correctAnswer: '3 mW' };
  const record = vi.fn().mockResolvedValue(undefined);
  render(<QuizTaker quiz={{ ...quiz, questions: [q] }} onClose={vi.fn()} onRecord={record} />);
  const input = () => screen.getByRole('textbox', { name: 'Fill in the blank: Power is blank.' });
  const enter = (value: string) => fireEvent.change(input(), { target: { value } });
  enter('  ');
  expect(screen.getByText('Submit Answer')).toBeDisabled();
  enter('3 MW');
  expect(screen.queryByText('3 mW')).toBeNull();
  fireEvent.click(screen.getByText('Submit Answer'));
  expect(input()).toBeDisabled();
  expect(screen.getByText('Incorrect')).toBeVisible();
  fireEvent.click(screen.getByText('Finish Quiz'));
  await screen.findByText('Retry missed (1)');
  expect(record).toHaveBeenCalledWith(expect.objectContaining({ missed: [{ ...q, response: '3 MW' }] }));
  fireEvent.click(screen.getByText('Retry missed (1)'));
  expect(input()).toHaveValue('');
  enter(' 3   mW ');
  fireEvent.click(screen.getByText('Submit Answer'));
  expect(screen.getByText('Correct!')).toBeVisible();
});

it('submits multi-select explicitly, grades exact sets and clears choices on retry', async () => {
  const q = { ...quiz.questions[0], type: 'multi-select' as const, options: ['A, B', 'C', 'D'], correctAnswer: ['C', 'A, B'] };
  const record = vi.fn().mockResolvedValue(undefined);
  render(<QuizTaker quiz={{ ...quiz, questions: [q] }} onClose={vi.fn()} onRecord={record} />);
  const click = (name: string) => fireEvent.click(screen.getByText(name));
  expect(screen.getByText('Submit Answer')).toBeDisabled();
  click('C');
  expect(screen.queryByText('Because.')).toBeNull();
  click('Submit Answer');
  expect(screen.getByText('Incorrect')).toBeVisible();
  expect(screen.getByLabelText('C')).toBeDisabled();
  click('Finish Quiz');
  await screen.findByText('Retry missed (1)');
  expect(record).toHaveBeenCalledWith(expect.objectContaining({ score: 0, missed: [{ ...q, selected: ['C'] }], unknown: 0 }));
  click('Retry missed (1)');
  expect(screen.getByLabelText('C')).not.toBeChecked();
  click('A, B');
  click('D');
  click('D');
  click('C');
  click('Submit Answer');
  expect(screen.getByText('Correct!')).toBeVisible();
});

it('reveals an optional hint before answering and resets it for the next question', () => {
  const question = { ...quiz.questions[0], hint: 'Consider which answer says yes.' };
  const second = { ...question, id: 'second', question: 'Another question?', hint: 'Second nudge.' };
  render(<QuizTaker quiz={{ ...quiz, questions: [question, second], totalQuestions: 2 }} onClose={vi.fn()} />);
  const show = screen.getByRole('button', { name: 'Show hint' });
  expect(show).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText(/Hint:/)).not.toBeInTheDocument();
  fireEvent.click(show);
  expect(screen.getByText('Hint: Consider which answer says yes.')).toBeVisible();
  const hide = screen.getByRole('button', { name: 'Hide hint' });
  expect(hide).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(hide);
  expect(screen.queryByText(/Hint:/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show hint' }));
  fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
  expect(screen.queryByText(/Hint:/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /hint/i })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next Question' }));
  expect(screen.queryByText(/Hint:/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show hint' }));
  expect(screen.getByText('Hint: Second nudge.')).toBeVisible();
});

it('keeps repeated summary bullets and takeaways without duplicate React keys', () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { unmount } = render(<SummaryViewer summary={{ ...summary, content: '- Same\n- Same' }} documentTitle="Notes" onClose={vi.fn()} />);
  expect(screen.getAllByText('Same')).toHaveLength(2);
  unmount();
  render(<KeyTakeawaysPanel takeaways={['Same', 'Same']} documentTitle="Notes" onClose={vi.fn()} />);
  expect(screen.getAllByText('Same')).toHaveLength(2);
  expect(errors).not.toHaveBeenCalled();
});
