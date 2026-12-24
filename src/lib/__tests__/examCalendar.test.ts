import { expect, it } from 'vitest';
import { examCalendar } from '../examCalendar';

it('exports one all-day exam, folds UTF-8 and escapes user text', () => {
  const text = examCalendar('123', 'Lab; A,B\\C\nEND:VEVENT' + '🌱'.repeat(40), '2028-02-29');
  expect(text).toContain('DTSTART;VALUE=DATE:20280229\r\n');
  expect(text).toContain('DURATION:P1D\r\n');
  expect(text.replace(/\r\n /g, '')).toContain('SUMMARY:Exam: Lab\\; A\\,B\\\\C\\nEND:VEVENT' + '🌱'.repeat(40));
  expect(text.split('\r\n').filter(line => line === 'END:VEVENT')).toHaveLength(1);
  for (const line of text.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
});

it('rejects invalid dates and field injection through a saved ID', () => {
  expect(examCalendar('id', 'Lab', '2027-02-29')).toBe('');
  expect(examCalendar('id\r\nBEGIN:VEVENT', 'Lab', '2027-01-01')).toBe('');
});
