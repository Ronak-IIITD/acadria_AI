import React, { useState, useEffect, useId } from 'react';
import CloseIcon from './icons/CloseIcon';
import CheckCircleIcon from './icons/CheckCircleIcon';
import XCircleIcon from './icons/XCircleIcon';
import ChevronRightIcon from './icons/ChevronRightIcon';
import ChevronLeftIcon from './icons/ChevronLeftIcon';
import TrophyIcon from './icons/TrophyIcon';
import ClockIcon from './icons/ClockIcon';
import { gradeQuiz, isCorrectAnswer, validMathAnswer, type Quiz, type QuizAnswer, type QuizQuestion } from '@/domain/studyTypes';
import MathAnswer from './MathAnswer';
import MultiSelectAnswers from './MultiSelectAnswers';
import FillBlank from './FillBlank';
import WorkspaceDialog from './WorkspaceDialog';
import type { Attempt, Source } from '../services/library';
import type { PracticeDraft } from '../lib/studyStorage';

interface QuizTakerProps {
  quiz: Quiz;
  onClose: () => void;
  onComplete?: (score: number, totalQuestions: number) => void;
  onRecord?: (attempt: Attempt) => Promise<void>;
  sources?: Source[];
  onSource?: (ref: Source) => void;
  initialDraft?: PracticeDraft;
  onDraftChange?: (draft: PracticeDraft) => void;
}

function restoredAnswers(draft?: PracticeDraft) {
  const answers: Record<string, QuizAnswer> = {};
  draft?.questions.forEach((question, index) => {
    const answer = draft.answers[index];
    if (answer !== null && answer !== undefined) answers[question.id] = answer;
  });
  return answers;
}

function QuizAnswerOptions({ question, userAnswer, hasAnswered, onAnswer }: {
  question: QuizQuestion;
  userAnswer?: QuizAnswer;
  hasAnswered: boolean;
  onAnswer: (answer: string) => void;
}) {
  const options = question.type === 'true-false' ? ['True', 'False'] : question.options;
  if (!options || !['multiple-choice', 'true-false'].includes(question.type)) return null;
  return <div className="space-y-3 mb-6">
    {[...new Set(options)].map(option => {
      const isSelected = userAnswer === option;
      const isCorrectOption = option === question.correctAnswer;
      const resultClass = isCorrectOption ? 'border-success bg-success-soft '
        : isSelected ? 'border-error bg-error-soft ' : 'border-default';
      const indicatorClass = !hasAnswered || (!isCorrectOption && !isSelected) ? 'border-control'
        : isCorrectOption ? 'border-success bg-success-action' : 'border-error bg-error-action';
      return <button
        key={option}
        onClick={() => onAnswer(option)}
        disabled={hasAnswered}
        className={`w-full p-4 text-left rounded-lg border-2 transition-colors disabled:opacity-100 ${
          hasAnswered ? resultClass : 'border-default hover:border-accent hover:bg-selected cursor-pointer'
        }`}>
        <div className="flex items-center gap-3">
          <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${indicatorClass}`}>
            {hasAnswered && (isCorrectOption || isSelected) && (isCorrectOption
              ? <CheckCircleIcon className="w-4 h-4 text-on-action" />
              : <XCircleIcon className="w-4 h-4 text-on-action" />)}
          </div>
          <span className={`text-primary font-medium ${question.type === 'true-false' ? 'text-lg' : ''}`}>{option}</span>
        </div>
      </button>;
    })}
  </div>;
}

export default function QuizTaker({ quiz, onClose, onComplete, onRecord, sources, onSource, initialDraft, onDraftChange }: QuizTakerProps) {
  const [record, setRecord] = useState<'saving' | 'saved' | 'failed'>();
  const [questions, setQuestions] = useState(() => initialDraft?.questions ?? quiz.questions);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(() => initialDraft?.index ?? 0);
  const [userAnswers, setUserAnswers] = useState<Record<string, QuizAnswer>>(() => restoredAnswers(initialDraft));
  const [selected, setSelected] = useState<string[]>(() => initialDraft?.selected ?? []);
  const [draft, setDraft] = useState(() => initialDraft?.draft ?? '');
  const [hintOpen, setHintOpen] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);
  const [startTime, setStartTime] = useState(() => Date.now() - (initialDraft?.seconds ?? 0) * 1000);
  const [elapsedTime, setElapsedTime] = useState(() => initialDraft?.seconds ?? 0);
  const hintId = useId();

  const currentQuestion = questions[currentQuestionIndex];
  const isLastQuestion = currentQuestionIndex === questions.length - 1;
  const hasAnswered = Object.hasOwn(userAnswers, currentQuestion.id);
  const unknown = Object.values(userAnswers).filter(value => value === '').length;
  const answeredCorrectly = (q: QuizQuestion) => isCorrectAnswer(q, userAnswers[q.id]);
  const isCorrect = answeredCorrectly(currentQuestion);

  useEffect(() => {
    if (isCompleted) return;
    const timer = setInterval(() => {
      setElapsedTime(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [startTime, isCompleted]);

  useEffect(() => {
    if (isCompleted || !onDraftChange) return;
    onDraftChange({
      questions,
      index: currentQuestionIndex,
      answers: questions.map(question => Object.hasOwn(userAnswers, question.id) ? userAnswers[question.id] : null),
      draft,
      selected,
      seconds: Math.max(0, Math.floor((Date.now() - startTime) / 1000)),
    });
  }, [questions, currentQuestionIndex, userAnswers, draft, selected, startTime, isCompleted, onDraftChange]);

  const handleAnswer = (answer: QuizAnswer) => {
    if (hasAnswered) return;

    setUserAnswers((prev) => ({
      ...prev,
      [currentQuestion.id]: answer,
    }));

    setSelected([]);
    setDraft('');
  };

  const handleNext = () => {
    if (isLastQuestion) {
      const seconds = Math.max(0, Math.floor((Date.now() - startTime) / 1000));
      setElapsedTime(seconds);
      setIsCompleted(true);
      const result = gradeQuiz(questions, questions.map(q => userAnswers[q.id]), seconds);
      onComplete?.(result.score, result.total);
      if (onRecord) {
        setRecord('saving');
        onRecord(result)
          .then(() => setRecord('saved'), () => setRecord('failed'));
      }
    } else {
      setCurrentQuestionIndex((prev) => prev + 1);
      setHintOpen(false);
    }
  };

  const handlePrevious = () => {
    if (currentQuestionIndex > 0) {
      setCurrentQuestionIndex((prev) => prev - 1);
      setHintOpen(false);
    }
  };

  const retry = (nextQuestions: QuizQuestion[]) => {
    setQuestions(nextQuestions);
    setRecord(undefined);
    setCurrentQuestionIndex(0);
    setUserAnswers({});
    setSelected([]);
    setDraft('');
    setHintOpen(false);
    setStartTime(Date.now());
    setElapsedTime(0);
    setIsCompleted(false);
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const getDifficultyColor = (difficulty: string) => {
    switch (difficulty) {
      case 'easy': return 'text-success bg-success-soft ';
      case 'medium': return 'text-warning bg-warning-soft ';
      case 'hard': return 'text-error bg-error-soft ';
      default: return 'text-secondary bg-sidebar ';
    }
  };

  if (isCompleted) {
    const missed = questions.filter(q => !answeredCorrectly(q));
    const score = questions.length - missed.length;
    const percentage = Math.round((score / questions.length) * 100);
    const isPassing = percentage >= 70;

    return (
      <WorkspaceDialog label="Quiz results" onClose={onClose}>
        <div className="workspace-dialog-panel bg-surface  rounded-2xl shadow-2xl max-w-lg w-full p-8 relative">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-2 hover:bg-hover  rounded-full transition-colors"
            aria-label="Close quiz"
          >
            <CloseIcon className="w-5 h-5 text-secondary" />
          </button>

          <div className="text-center">
            <div className={`inline-flex p-4 rounded-full mb-4 ${isPassing ? 'bg-success-soft ' : 'bg-warning-soft '}`}>
              <TrophyIcon className={`w-12 h-12 ${isPassing ? 'text-success' : 'text-warning'}`} />
            </div>

            <h2 className="text-2xl font-bold text-primary  mb-2">
              Quiz Complete!
            </h2>

            <div className="text-6xl font-bold mb-4">
              <span className={isPassing ? 'text-success' : 'text-warning'}>
                {percentage}%
              </span>
            </div>

            <p className="text-lg text-secondary  mb-6">
              You answered <span className="font-semibold text-primary ">{score}</span> out of{' '}
              <span className="font-semibold text-primary ">{questions.length}</span> questions correctly
            </p>

            <div className="flex items-center justify-center gap-4 text-sm text-secondary  mb-8">
              <div className="flex items-center gap-2">
                <ClockIcon className="w-4 h-4" />
                <span>{formatTime(elapsedTime)}</span>
              </div>
            </div>

            {unknown > 0 && <p>{unknown} marked unknown</p>}
            {record && <p className="mb-3 text-sm" role={record === 'failed' ? 'alert' : 'status'}>
              {record === 'saving' ? 'Saving result…' : record === 'saved' ? 'Saved to progress' :
                'Could not confirm the save. Check Progress before leaving.'}
            </p>}
            {missed.length > 0 && (
              <button
                disabled={record === 'saving'}
                onClick={() => retry(missed)}
                className="mb-3 w-full py-3 px-4 bg-action text-on-action rounded-lg font-medium hover:bg-action-hover"
              >
                Retry missed ({missed.length})
              </button>
            )}
            <div className="flex gap-3">
              <button
                onClick={onClose}
                className="flex-1 py-3 px-4 bg-sidebar  text-primary  rounded-lg font-medium hover:bg-hover  transition-colors"
              >
                Close
              </button>
              <button
                disabled={record === 'saving'}
                onClick={() => retry(quiz.questions)}
                className="flex-1 py-3 px-4 bg-sidebar text-primary rounded-lg font-medium hover:bg-hover"
              >
                Retry Quiz
              </button>
            </div>
          </div>
        </div>
      </WorkspaceDialog>
    );
  }

  return (
    <WorkspaceDialog label="Practice quiz" onClose={onClose}>
      <div className="workspace-dialog-panel bg-surface  rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="sticky top-0 bg-surface  border-b border-default  p-6 z-10">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className={`px-3 py-1 rounded-full text-xs font-medium ${getDifficultyColor(currentQuestion.difficulty)}`}>
                {currentQuestion.difficulty.charAt(0).toUpperCase() + currentQuestion.difficulty.slice(1)}
              </div>
              <div className="flex items-center gap-2 text-sm text-secondary ">
                <ClockIcon className="w-4 h-4" />
                <span>{formatTime(elapsedTime)}</span>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-hover  rounded-full transition-colors"
              aria-label="Close quiz"
            >
              <CloseIcon className="w-5 h-5 text-secondary" />
            </button>
          </div>

          {/* Progress Bar */}
          <div className="mb-4">
            <div className="flex justify-between text-sm text-secondary  mb-2">
              <span>Question {currentQuestionIndex + 1} of {questions.length}</span>
              <span>{Object.keys(userAnswers).length} answered</span>
            </div>
            <div className="h-2 bg-sidebar  rounded-full overflow-hidden">
              <div
                className="h-full bg-action   transition-[width] duration-300"
                style={{ width: `${((currentQuestionIndex + 1) / questions.length) * 100}%` }}
              />
            </div>
          </div>
        </div>

        {/* Question Content */}
        <div className="p-6">
          <h3 className="text-xl font-semibold text-primary  mb-6">
            {currentQuestion.type === 'fill-in-the-blank' ? 'Fill in the blank' : currentQuestion.question}
          </h3>

          {currentQuestion.hint && !hasAnswered && (
            <div className="mb-4">
              <button type="button" className="button-ghost" aria-expanded={hintOpen} aria-controls={hintId}
                onClick={() => setHintOpen(open => !open)}>
                {hintOpen ? 'Hide hint' : 'Show hint'}
              </button>
              {hintOpen && <p id={hintId} className="mt-2 text-sm text-secondary">Hint: {currentQuestion.hint}</p>}
            </div>
          )}

          {/* Answer Options */}
          <QuizAnswerOptions question={currentQuestion} userAnswer={userAnswers[currentQuestion.id]}
            hasAnswered={hasAnswered} onAnswer={handleAnswer} />

          {currentQuestion.type === 'multi-select' && <div className="mb-6">
            <MultiSelectAnswers options={currentQuestion.options!} answer={userAnswers[currentQuestion.id] ?? selected}
              disabled={hasAnswered} onChange={setSelected} />
            {!hasAnswered && <button className="mt-3 px-6 py-2 bg-action text-on-action rounded-lg disabled:opacity-50"
              disabled={!selected.length} onClick={() => handleAnswer(selected)}>Submit Answer</button>}
          </div>}

          {['short-answer', 'fill-in-the-blank', 'math'].includes(currentQuestion.type) && (
            <div className="mb-6">
              {currentQuestion.type === 'math' ?
                <MathAnswer number={currentQuestionIndex + 1} math={currentQuestion.math!}
                  value={userAnswers[currentQuestion.id] ?? draft} onChange={setDraft} disabled={hasAnswered} /> :
              currentQuestion.type === 'fill-in-the-blank' ?
                <FillBlank prompt={currentQuestion.question} value={userAnswers[currentQuestion.id] ?? draft}
                  onChange={setDraft} disabled={hasAnswered} /> : <textarea
                value={userAnswers[currentQuestion.id] ?? draft}
                onChange={(e) => setDraft(e.target.value)}
                disabled={hasAnswered}
                placeholder="Type your answer here..."
                aria-label="Your answer"
                className="w-full p-4 border-2 border-control rounded-lg focus:border-accent bg-surface text-primary resize-none"
                rows={4}
              />}
              {!hasAnswered && (
                <button
                  onClick={() => handleAnswer(draft.trim())}
                  disabled={!draft.trim() || (currentQuestion.type === 'math' && !validMathAnswer(currentQuestion.math, draft))}
                  className="mt-3 px-6 py-2 bg-action text-on-action rounded-lg font-medium hover:bg-action-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Submit Answer
                </button>
              )}
            </div>
          )}

          {!hasAnswered && <button className="button-ghost" onClick={() => handleAnswer('')}>I don’t know</button>}
          {hasAnswered && (
            <div role="status" className={`p-4 rounded-lg border-2 ${
              isCorrect
                ? 'bg-success-soft  border-success '
                : 'bg-error-soft  border-error '
            }`}>
              <div className="flex items-start gap-3">
                {isCorrect ? (
                  <CheckCircleIcon className="w-5 h-5 text-success flex-shrink-0 mt-0.5" />
                ) : (
                  <XCircleIcon className="w-5 h-5 text-error flex-shrink-0 mt-0.5" />
                )}
                <div>
                  <p className={`font-semibold mb-2 ${isCorrect ? 'text-success ' : 'text-error '}`}>
                    {isCorrect ? 'Correct!' : userAnswers[currentQuestion.id] === '' ? 'Marked for review' : 'Incorrect'}
                  </p>
                  {!isCorrect && (
                    <p className="text-sm text-primary  mb-2">
                      {Array.isArray(currentQuestion.correctAnswer)
                        ? <>Correct answers: {currentQuestion.correctAnswer.map(value =>
                          <span className="block font-semibold" key={value}>{value}</span>)}</>
                        : <>The correct answer is: <span className="font-semibold">{currentQuestion.correctAnswer}</span></>}
                    </p>
                  )}
                  <p className="text-sm text-primary ">
                    {currentQuestion.explanation}
                  </p>
                  {currentQuestion.sourceIndexes?.map(i => {
                    const ref = sources?.[i];
                    return ref && <blockquote key={i} className="border-l-2 pl-3 mt-3 text-sm">
                      {onSource ? <button type="button" className="underline" onClick={() => onSource(ref)}>
                        Open {ref.title}{ref.page_index != null ? `, page ${ref.page_index + 1}` : ''}
                      </button> : <strong>{ref.title}{ref.page_index != null ? `, page ${ref.page_index + 1}` : ''}</strong>}
                      <p>{ref.quote}</p>
                    </blockquote>;
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Navigation */}
        <div className="sticky bottom-0 bg-surface  border-t border-default  p-6">
          <div className="flex gap-3">
            <button
              onClick={handlePrevious}
              disabled={currentQuestionIndex === 0}
              className="px-4 py-3 bg-sidebar  text-primary  rounded-lg font-medium hover:bg-hover  transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              <ChevronLeftIcon className="w-4 h-4" />
              Previous
            </button>
            <button
              onClick={handleNext}
              disabled={!hasAnswered}
              className="flex-1 py-3 px-4 bg-action   text-on-action rounded-lg font-medium hover:shadow-lg hover:scale-105 transition-[box-shadow,transform] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100 flex items-center justify-center gap-2"
            >
              {isLastQuestion ? 'Finish Quiz' : 'Next Question'}
              {!isLastQuestion && <ChevronRightIcon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </WorkspaceDialog>
  );
}
