import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Onboarding from '../Onboarding';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('resumes a skipped draft only for its owner and clears it after saving', async () => {
  const user = {
    id: 'learner-a', fullName: '', email: 'private@example.test',
    unsafeMetadata: { studyInterests: ['Science'], studyCourse: 'Physics', other: true },
    update: vi.fn(), updateMetadata: vi.fn(),
  };
  const onComplete = vi.fn();
  const setup = <Onboarding user={user} onComplete={onComplete} />;
  const view = render(setup);
  const next = () => fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  next();
  fireEvent.change(screen.getByLabelText('Display Name'), { target: { value: 'Ada' } });
  next();
  expect(screen.getByLabelText('Course')).toHaveValue('Physics');
  expect(screen.getByRole('button', { name: 'Science' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.change(screen.getByLabelText('Study goal'), { target: { value: ' Explain TCP ' } });
  fireEvent.change(screen.getByLabelText('Course'), { target: { value: 'Networks' } });
  fireEvent.change(screen.getByLabelText('Exam date'), { target: { value: '2030-03-01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
  expect(onComplete).toHaveBeenCalledOnce();
  expect(user.update).not.toHaveBeenCalled();
  expect(user.updateMetadata).not.toHaveBeenCalled();
  expect(JSON.stringify(sessionStorage)).not.toContain(user.email);
  view.rerender(<Onboarding user={{ id: 'learner-b', fullName: 'Ben' }} onComplete={vi.fn()} />);
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
  next();
  expect(screen.getByLabelText('Display Name')).toHaveValue('Ben');
  next();
  expect(screen.getByLabelText('Study goal')).toHaveValue('');
  expect(screen.getByLabelText('Course')).toHaveValue('');
  view.rerender(setup);
  expect(screen.getByLabelText('Study goal')).toHaveValue(' Explain TCP ');
  expect(screen.getByLabelText('Exam date')).toHaveValue('2030-03-01');
  next();
  view.unmount();
  render(setup);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Get Started' })));
  expect(user.update).toHaveBeenCalledWith({ firstName: 'Ada', lastName: '' });
  expect(user.updateMetadata).toHaveBeenCalledWith({ unsafeMetadata: {
    studyInterests: ['Science'], studyGoal: 'Explain TCP', studyCourse: 'Networks', examDate: '2030-03-01',
  } });
  expect(JSON.stringify(sessionStorage)).not.toContain('Networks');
});

it('keeps drafts out of storage on shared devices', () => {
  vi.mocked(localStorage.getItem).mockImplementation(key => key === 'clearOnSignOut:shared' ? 'true' : null);
  try {
    render(<Onboarding user={{ id: 'shared' }} onComplete={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(screen.getByLabelText('Display Name'), { target: { value: 'Private name' } });
    expect(JSON.stringify(sessionStorage)).not.toContain('Private name');
  } finally {
    vi.mocked(localStorage.getItem).mockReset();
  }
});

it('stops a pending save when the signed-in account changes', async () => {
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const user = { id: 'a', fullName: 'Ada', updateMetadata: () => pending, update: vi.fn() };
  const onComplete = vi.fn();
  const view = render(<Onboarding user={user} onComplete={onComplete} />);
  for (let step = 0; step < 2; step++) fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.click(screen.getByRole('button', { name: 'Science' }));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.click(screen.getByRole('button', { name: 'Get Started' }));
  expect(screen.getByRole('button', { name: 'Skip for now' })).toBeDisabled();
  view.rerender(<Onboarding user={{ id: 'b' }} onComplete={onComplete} />);
  await act(async () => finish());
  expect(user.update).not.toHaveBeenCalled();
  expect(onComplete).not.toHaveBeenCalled();
});

it('allows immediate skip without a name or available draft storage', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
  const onComplete = vi.fn();
  render(<Onboarding user={{ id: 'learner-a' }} onComplete={onComplete} />);
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(screen.getByRole('status')).toHaveTextContent(/resume/i);
  fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
  expect(onComplete).toHaveBeenCalledOnce();
});

it('keeps setup navigation, labeled profile fields, topic selection, and Clerk profile updates working', async () => {
  vi.useFakeTimers();
  const update = vi.fn().mockResolvedValue(undefined);
  const onComplete = vi.fn();
  render(<Onboarding user={{ fullName: '', primaryEmailAddress: { emailAddress: 'learner@example.test' }, update }} onComplete={onComplete} />);
  expect(screen.getByRole('button', { name: /Switch to .* mode/ })).toBeInTheDocument();
  expect(screen.getByRole('progressbar', { name: 'Account setup' })).toHaveAttribute('aria-valuenow', '25');
  expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Display Name'), { target: { value: 'Ada Lovelace' } });
  expect(screen.getByLabelText('Email')).toHaveValue('learner@example.test');
  expect(screen.getByLabelText('Email')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  const topic = screen.getByRole('button', { name: 'Science' });
  fireEvent.click(topic);
  expect(topic).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(topic);
  expect(topic).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByLabelText('Display Name')).toHaveValue('Ada Lovelace');
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Get Started' })));
  expect(update).toHaveBeenCalledWith({ firstName: 'Ada', lastName: 'Lovelace' });
  act(() => vi.advanceTimersByTime(1000));
  expect(onComplete).toHaveBeenCalledOnce();
});

it('saves selected topics on the learner profile before completing onboarding', async () => {
  const updateMetadata = vi.fn().mockResolvedValue(undefined);
  render(<Onboarding user={{ fullName: 'Ada', update: vi.fn(), updateMetadata }} onComplete={vi.fn()} />);
  for (let step = 0; step < 2; step++) fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.click(screen.getByRole('button', { name: 'Science' }));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Get Started' })));
  expect(updateMetadata).toHaveBeenCalledWith({ unsafeMetadata: { studyInterests: ['Science'] } });
});

it('announces profile save failures and allows retry without completing setup', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const update = vi.fn().mockRejectedValue(new Error('Synthetic failure'));
  const onComplete = vi.fn();
  render(<Onboarding user={{ fullName: 'Ada', update }} onComplete={onComplete} />);
  for (let step = 0; step < 3; step++) fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.click(screen.getByRole('button', { name: 'Get Started' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t save your profile. Please try again.');
  expect(screen.getByRole('button', { name: 'Get Started' })).toBeEnabled();
  expect(onComplete).not.toHaveBeenCalled();
});
