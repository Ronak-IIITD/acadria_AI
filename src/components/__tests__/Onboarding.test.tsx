import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Onboarding from '../Onboarding';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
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
