import React, { useId, useState } from 'react';
import CloseIcon from './icons/CloseIcon';
import SparklesIcon from './icons/SparklesIcon';
import BrainIcon from './icons/BrainIcon';
import WorkspaceDialog from './WorkspaceDialog';
import type { QuizQuestion } from '../domain/studyTypes';

interface QuizGeneratorProps {
  documentTitle: string;
  onGenerate: (count: number, difficulty: 'easy' | 'medium' | 'hard' | 'mixed') => void;
  onManual?: (questions: QuizQuestion[]) => void;
  generationError?: string;
  onClose: () => void;
  isLoading?: boolean;
}

export default function QuizGenerator({
  documentTitle,
  onGenerate,
  onManual,
  generationError,
  onClose,
  isLoading = false,
}: QuizGeneratorProps) {
  const [questionCount, setQuestionCount] = useState(5);
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard' | 'mixed'>('mixed');
  const countId = useId();
  const [manual, setManual] = useState(false);
  const blank = { question: '', correctAnswer: '', explanation: '' };
  const [rows, setRows] = useState([blank]);
  const prompts = rows.map(row => row.question.trim());
  const duplicate = new Set(prompts.filter(Boolean)).size !== prompts.filter(Boolean).length;
  const ready = !isLoading && !duplicate && rows.every(row => row.question.trim() && row.correctAnswer.trim());

  const handleGenerate = () => {
    if (questionCount >= 1 && questionCount <= 20) {
      onGenerate(questionCount, difficulty);
    }
  };

  const difficultyOptions = [
    { value: 'easy', label: 'Easy', emoji: '😊', color: 'green' },
    { value: 'medium', label: 'Medium', emoji: '🤔', color: 'yellow' },
    { value: 'hard', label: 'Hard', emoji: '😰', color: 'red' },
    { value: 'mixed', label: 'Mixed', emoji: '🎲', color: 'purple' },
  ] as const;

  return (
    <WorkspaceDialog label="Generate quiz" onClose={onClose}>
      <div className="workspace-dialog-panel bg-surface  rounded-2xl shadow-2xl max-w-md w-full p-6 relative">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-2 hover:bg-hover  rounded-full transition-colors"
          aria-label="Close quiz generator"
        >
          <CloseIcon className="w-5 h-5 text-secondary" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 mb-6 pr-9">
          <div className="p-3 bg-action   rounded-xl">
            <BrainIcon className="w-6 h-6 text-on-action" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xl font-semibold text-primary ">
              {manual ? 'Write a practice quiz' : 'Generate Quiz'}
            </h2>
            <p className="text-sm text-secondary  truncate">
              {documentTitle}
            </p>
          </div>
        </div>

        {onManual && <div className="flex gap-2 mb-4 text-sm">
          <button className="workspace-choice flex-1 rounded-lg border" aria-pressed={!manual}
            disabled={isLoading} onClick={() => setManual(false)}>Generate with AI</button>
          <button className="workspace-choice flex-1 rounded-lg border" aria-pressed={manual}
            disabled={isLoading} onClick={() => setManual(true)}>Write my own</button>
        </div>}
        {manual && onManual ? (
          <form className="study-form !p-0" autoComplete="off" onSubmit={event => {
            event.preventDefault();
            if (ready) onManual(rows.map((row, index) => ({
              id: `manual-${index}`, type: 'short-answer', difficulty, sourceIndexes: [0],
              question: row.question.trim(), correctAnswer: row.correctAnswer.trim(), explanation: row.explanation.trim(),
            })));
          }}>
            <p>Write up to 20 short-answer questions. Answers must match exactly, including capitalization. Practice results go to Progress.</p>
            {rows.map((row, index) => (
              <fieldset key={index} className="grid gap-3 border-t pt-3" disabled={isLoading}>
                {(['question', 'correctAnswer', 'explanation'] as const).map(field => (
                  <label key={field} className="grid gap-1">
                    {field === 'question' ? `Question ${index + 1}` : field === 'correctAnswer'
                      ? `Answer ${index + 1}` : `Explanation ${index + 1} (optional)`}
                    <input required={field !== 'explanation'} maxLength={field === 'correctAnswer' ? 200 : 600}
                      value={row[field]} onChange={event => setRows(rows.map((item, i) =>
                        i === index ? { ...item, [field]: event.target.value } : item))} />
                  </label>
                ))}
                {rows.length > 1 && <button type="button" className="button-ghost"
                  onClick={() => setRows(rows.filter((_, i) => i !== index))}>Remove question {index + 1}</button>}
              </fieldset>
            ))}
            {duplicate && <p role="alert">Give each question a different prompt.</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="button-ghost" disabled={isLoading || rows.length >= 20}
                onClick={() => setRows([...rows, blank])}>Add question</button>
              <button className="button-primary disabled:opacity-50" disabled={!ready}>Start practice</button>
            </div>
          </form>
        ) : <>
        {generationError && !isLoading && <p role="alert" className="mb-4 text-sm text-error break-words">{generationError}</p>}
        {/* Question Count */}
        <div className="mb-6">
          <label htmlFor={countId} className="block text-sm font-medium text-primary  mb-3">
            Number of Questions
          </label>
          <div className="flex gap-2 mb-3">
            {[5, 10, 15, 20].map((count) => (
              <button
                key={count}
                 onClick={() => setQuestionCount(count)}
                 aria-pressed={questionCount === count}
                className={`flex-1 py-2 px-3 rounded-lg font-medium transition-[background-color,color,box-shadow,transform] ${
                  questionCount === count
                    ? 'bg-action text-on-action shadow-md scale-105'
                    : 'bg-sidebar  text-primary  hover:bg-hover '
                }`}
              >
                {count}
              </button>
            ))}
          </div>
          <input
            type="range"
            id={countId}
            min="1"
            max="20"
            value={questionCount}
            onChange={(e) => setQuestionCount(parseInt(e.target.value))}
            className="w-full h-2 bg-control rounded-lg appearance-none cursor-pointer accent-accent"
          />
          <div className="flex justify-between text-xs text-secondary  mt-1">
            <span>1</span>
            <span className="font-semibold text-accent">{questionCount}</span>
            <span>20</span>
          </div>
        </div>

        {/* Difficulty Selection */}
        <fieldset className="mb-6">
          <legend className="block text-sm font-medium text-primary  mb-3">
            Difficulty Level
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {difficultyOptions.map((option) => (
              <button
                key={option.value}
                onClick={() => setDifficulty(option.value)}
                className="workspace-choice p-3 rounded-lg border transition-colors"
                aria-pressed={difficulty === option.value}
              >
                <div className="text-sm font-medium">
                  {option.label}
                </div>
              </button>
            ))}
          </div>
        </fieldset>

        {/* Info Box */}
        <div className="bg-selected  border border-accent  rounded-lg p-3 mb-6">
          <div className="flex gap-2 text-sm text-accent ">
            <SparklesIcon className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <p>
              AI will generate {questionCount} {difficulty === 'mixed' ? 'mixed difficulty' : difficulty} question{questionCount !== 1 ? 's' : ''} based on your document content.
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex gap-3">
          <button
            onClick={onClose}
            disabled={isLoading}
            className="flex-1 py-3 px-4 bg-sidebar  text-primary  rounded-lg font-medium hover:bg-hover  transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Cancel
          </button>
          <button
            onClick={handleGenerate}
            disabled={isLoading || questionCount < 1 || questionCount > 20}
            className="flex-1 py-3 px-4 bg-action   text-on-action rounded-lg font-medium hover:shadow-lg hover:scale-105 transition-[box-shadow,transform] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100 flex items-center justify-center gap-2"
          >
            {isLoading ? (
              <>
                <div className="w-4 h-4 border-2 border-accent border-t-transparent rounded-full animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <SparklesIcon className="w-4 h-4" />
                Generate Quiz
              </>
            )}
          </button>
        </div>
        </>}
      </div>
    </WorkspaceDialog>
  );
}
