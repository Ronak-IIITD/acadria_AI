import { useId } from 'react';
import { blankLimit, type QuizAnswer } from '../domain/studyTypes';

export default function FillBlank({ prompt, value, onChange, disabled }: {
  prompt: string; value: QuizAnswer; onChange: (text: string) => void; disabled?: boolean;
}) {
  const help = useId();
  const [before, after] = prompt.split('___');
  return <div className="[overflow-wrap:anywhere]">
    <label>{before}
      <input type="text" aria-label={`Fill in the blank: ${before}blank${after}`} aria-describedby={help}
        className="my-1 max-w-full rounded-lg border-2 border-control bg-surface p-2 text-primary"
        style={{ width: '16ch' }} value={value} disabled={disabled} autoComplete="off" autoCapitalize="none"
        spellCheck={false} onChange={event => onChange([...event.target.value].slice(0, blankLimit).join(''))} />
      {after}</label>
    <p id={help} className="mt-2 text-sm text-secondary">Case matters. Extra spaces are ignored. Up to {blankLimit} characters.</p>
  </div>;
}
