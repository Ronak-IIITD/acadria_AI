import { useId } from 'react';
import { millionths, type QuizAnswer } from '../domain/studyTypes';

export default function NumericAnswer({ number, unit, value, onChange, disabled }: {
  number: number; unit: string; value: QuizAnswer; onChange: (text: string) => void; disabled?: boolean;
}) {
  const help = useId();
  const invalid = typeof value === 'string' && !!value.trim() && millionths(value) === undefined;
  return <div>
    <label>Numeric answer {number} in {unit}
      <input type="text" className="w-full p-3 rounded-lg border-2 border-control bg-surface text-primary"
        autoComplete="off" spellCheck={false} maxLength={120} value={value} disabled={disabled}
        aria-invalid={invalid} aria-describedby={help} onChange={e => onChange(e.target.value)} />
    </label>
    <div id={help} className="mt-2 text-sm text-secondary">
      Enter the exact number without units. Use a decimal point, up to 10 digits before it and 6 after.
      Extra zeros are fine. No rounding, fractions or exponents.
      <p role="status">{invalid ? 'Enter a number like -0.25. Invalid answers count as incorrect.' : ''}</p>
    </div>
  </div>;
}
