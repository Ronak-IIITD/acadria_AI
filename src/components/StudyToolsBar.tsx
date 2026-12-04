import LiquidGlass from 'liquid-glass-react';
import { MessageSquare, Layers, ListChecks } from 'lucide-react';

interface StudyToolsBarProps {
  onQuizClick: () => void;
  onFlashcardsClick: () => void;
  disabled?: boolean;
}

export default function StudyToolsBar({ onQuizClick, onFlashcardsClick, disabled = false }: StudyToolsBarProps) {
  return (
    <div aria-label="Study tools" className="workspace-tools">
      <div className="workspace-conversation">
        <span className="workspace-tool-lens" aria-hidden="true">
          <LiquidGlass displacementScale={28} blurAmount={0.08} saturation={120}
            aberrationIntensity={0.4} elasticity={0} cornerRadius={14} padding="0"
            style={{ position: 'absolute', top: '50%', left: '50%', width: '100%', height: '100%' }}>
            <span className="workspace-lens-fill" />
          </LiquidGlass>
        </span>
        <MessageSquare size={17} aria-hidden="true" />
        <span>Conversation</span>
      </div>
      <div className="workspace-practice">
        <span>Make it stick</span>
        <button onClick={onFlashcardsClick} disabled={disabled} className="transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
          <Layers size={16} aria-hidden="true" /><span>Flashcards</span>
        </button>
        <button onClick={onQuizClick} disabled={disabled} className="transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
          <ListChecks size={17} aria-hidden="true" /><span>Quiz</span>
        </button>
      </div>
    </div>
  );
}
