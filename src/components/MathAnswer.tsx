import { useId } from 'react';
import { isSymbolic, validMathAnswer, type QuizAnswer, type QuizQuestion } from '../domain/studyTypes';

export default function MathAnswer({ number, math, value, onChange, disabled }: {
  number: number; math: NonNullable<QuizQuestion['math']>; value: QuizAnswer; onChange: (text: string) => void; disabled?: boolean;
}) {
  const help = useId();
  const symbolic = isSymbolic(math);
  const invalid = typeof value === 'string' && !!value.trim() && !validMathAnswer(math, value);
  return <div>
    <label>{symbolic ? `Expression ${number} in x` : `Numeric answer ${number} in ${math.left.unit}`}
      <input type="text" className="w-full p-3 rounded-lg border-2 border-control bg-surface text-primary"
        autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={120} value={value} disabled={disabled}
        aria-invalid={invalid} aria-describedby={help} onChange={e => onChange(e.target.value)} />
    </label>
    <div id={help} className="mt-2 text-sm text-secondary">
      {symbolic ? <>Equivalent expanded and factored forms count if all coefficients match exactly.
        Use x, +, −, *, parentheses and powers ^1 to ^4. Divide only by a positive number.
        Example: x*(x+3)/2. Use up to 10 digits before the decimal point and 6 after.
        Omit units and equals signs. Limit: 120 characters.</> :
        <>Enter the exact number without units. Use a decimal point, up to 10 digits before it and 6 after.
          Extra zeros are fine. No rounding, fractions or exponents.</>}
      <p role="status">{invalid && <>{symbolic ? 'Check the expression or simplify it to degree 4 or less.' :
        'Enter a number like -0.25.'} Invalid answers count as incorrect.</>}</p>
    </div>
  </div>;
}
