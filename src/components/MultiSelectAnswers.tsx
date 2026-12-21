import type { QuizAnswer } from '../domain/studyTypes';

export default function MultiSelectAnswers({ options, answer, onChange, disabled }: {
  options: string[]; answer: QuizAnswer; onChange: (values: string[]) => void; disabled?: boolean;
}) {
  const selected = Array.isArray(answer) ? answer : [];
  return <fieldset disabled={disabled} className="min-w-0">
    <legend>Select all that apply. Choose every correct answer and no others.</legend>
    {options.map(option => <label key={option} className="flex items-center gap-3 py-3 [overflow-wrap:anywhere]">
      <input type="checkbox" className="h-5 w-5 shrink-0" checked={selected.includes(option)}
        onChange={event => onChange(event.target.checked ? [...selected, option] : selected.filter(v => v !== option))} />
      {option}
    </label>)}
  </fieldset>;
}
