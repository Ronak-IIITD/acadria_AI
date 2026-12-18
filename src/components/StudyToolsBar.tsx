import { ArrowUpRight, BookOpen, Layers, Lightbulb, ListChecks, NotebookPen, ScrollText, SlidersHorizontal } from 'lucide-react';
import type { StudyFile } from '../types';

interface StudyToolsBarProps {
  files: StudyFile[];
  onQuizClick: () => void;
  onFlashcardsClick: () => void;
  onSummaryClick: () => void;
  onTakeawaysClick: () => void;
  onDraft: (question: string) => void;
  cardCounts?: Record<string, number>;
  onStudy?: (file: StudyFile) => void;
}

export default function StudyToolsBar({
  files, onQuizClick, onFlashcardsClick, onSummaryClick, onTakeawaysClick, onDraft, cardCounts, onStudy,
}: StudyToolsBarProps) {
  const tools = [
    { name: 'Summary', icon: ScrollText, run: onSummaryClick },
    { name: 'Quiz', icon: ListChecks, run: onQuizClick },
    { name: 'Flashcards', icon: Layers, run: onFlashcardsClick },
    { name: 'Notes', icon: NotebookPen, prompt: 'Turn my selected sources into structured study notes with key terms and examples.' },
    { name: 'Takeaways', icon: Lightbulb, run: onTakeawaysClick },
    { name: 'Lesson Plan', icon: BookOpen, prompt: 'Build a step-by-step lesson plan from my selected sources with practice questions for each topic.' },
  ];
  const decks = files.filter(file => cardCounts?.[file.id]);
  return (
    <section className="learn-panel" aria-label="Study tools">
      <h2>Generate</h2>
      <div className="learn-grid">
        {tools.map(({ name, icon: Icon, run, prompt }) => (
          <button key={name} onClick={run ?? (() => onDraft(prompt!))}
            title={prompt ? 'Prepare a question in chat' : name}>
            <span><Icon size={19} aria-hidden="true" /></span>{name}
            {prompt ? <ArrowUpRight size={15} aria-hidden="true" /> : <SlidersHorizontal size={15} aria-hidden="true" />}
          </button>
        ))}
      </div>
      <h2>My Sets</h2>
      {decks.length ? decks.map(file => (
        <button key={file.id} className="learn-deck" onClick={() => onStudy?.(file)}>
          <Layers size={18} aria-hidden="true" />
          <span className="truncate">{file.name}</span>
          <small>{cardCounts?.[file.id]} cards</small>
        </button>
      )) : <p>Flashcards you create for these sources will appear here.</p>}
    </section>
  );
}
