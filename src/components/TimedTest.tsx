import { useEffect, useState } from 'react';
import { attemptDraft, examData, saveItem, type Item } from '../services/library';
import WorkspaceDialog from './WorkspaceDialog';
import { gradeQuiz, type QuizAnswer } from '../domain/studyTypes';
import MultiSelectAnswers from './MultiSelectAnswers';
import FillBlank from './FillBlank';
import NumericAnswer from './NumericAnswer';

export default function TimedTest({ exam, onSaved, onClose }: {
  exam: Item; onSaved: (item: Item) => void; onClose: () => void;
}) {
  const [data] = useState(() => examData.parse(exam.data));
  const [answers, setAnswers] = useState(data.answers);
  const [now, setNow] = useState(Date.now);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const seconds = Math.max(0, Math.ceil((data.deadline - now) / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  function answer(index: number, value: QuizAnswer) {
    if (Date.now() >= data.deadline || saving) return;
    setAnswers(previous => previous.map((old, i) => i === index ? value : old));
  }

  async function finish(submit: boolean) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const elapsed = Math.max(0, Math.floor((Math.min(Date.now(), data.deadline) - data.started) / 1000));
      const next = submit ? attemptDraft(exam.title, exam.sources, gradeQuiz(
        data.questions.map((q, i) => ({ ...q, id: String(i), options: q.options ?? undefined })), answers, elapsed,
      )) : { ...exam, data: { ...data, answers } };
      onSaved(await saveItem(next, exam));
    } catch (reason) {
      setSaving(false);
      setError(reason instanceof Error ? reason.message : 'Could not save test.');
    }
  }

  function leave() {
    if (!saving && (answers === data.answers || window.confirm('Discard changes since the last save? The timer keeps running.'))) onClose();
  }
  return <WorkspaceDialog label="Timed test" onClose={leave}>
    <div className="workspace-dialog-panel study-form studio">
      <h2>{exam.title}</h2>
      {seconds ? <p role="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} remaining</p> :
        <p role="status">Time is up. Submit your saved answers for review.</p>}
      <p>Save before leaving. The timer continues while you’re away. Blank answers count as unknown.</p>
      <fieldset disabled={!seconds || saving} className="studio-pane">
        {data.questions.map((q, i) => <fieldset key={i}>
          <legend>{q.type === 'fill-in-the-blank' ? `Question ${i + 1} · Fill in the blank` : q.question}</legend>
          {q.type === 'math' ? <NumericAnswer number={i + 1} unit={q.math!.left.unit}
            value={answers[i]} onChange={value => answer(i, value)} /> :
            q.type === 'fill-in-the-blank' ? <FillBlank prompt={q.question} value={answers[i]} onChange={value => answer(i, value)} /> :
            q.type === 'multi-select' ? <MultiSelectAnswers options={q.options!} answer={answers[i]}
            onChange={values => answer(i, values)} /> :
            q.type === 'short-answer' ? <input aria-label={`Answer ${i + 1}`} maxLength={500}
            value={answers[i]} onChange={e => answer(i, e.target.value)} /> :
            (q.type === 'true-false' ? ['True', 'False'] : q.options!).map(value =>
              <label className="flex items-center gap-3" key={value}>
                <input type="radio" name={`q${i}`} checked={answers[i] === value} onChange={() => answer(i, value)} />{value}
              </label>)}
        </fieldset>)}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="study-actions">
        <button disabled={saving} onClick={leave}>Close</button>
        <button disabled={saving} onClick={() => finish(false)}>Save and close</button>
        <button className="studio-primary" disabled={saving} onClick={() => finish(true)}>Submit test</button>
      </div>
    </div>
  </WorkspaceDialog>;
}
