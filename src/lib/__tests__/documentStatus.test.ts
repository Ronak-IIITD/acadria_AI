import { expect, it } from 'vitest';
import type { StudyFile } from '../../types';
import { documentNotice } from '../documentStatus';

const base: StudyFile = { id: 'doc', name: 'Field.pdf', type: 'PDF', size: 10, content: '' };

it('returns no notice for ready files and keeps failure errors', () => {
  expect(documentNotice(base)).toBeNull();
  expect(documentNotice({ ...base, status: 'ready' })).toBeNull();
  expect(documentNotice({ ...base, status: 'processing' })).toMatch(/in progress/i);
  expect(documentNotice({ ...base, status: 'failed', error: 'Original file unavailable.' })).toBe('Original file unavailable.');
});

it('surfaces OCR limitations and unreadable coverage in partial notices', () => {
  const notice = documentNotice({
    ...base, status: 'partial',
    coverage: {
      unit_type: 'page', unit_count: 3, extracted_units: [0],
      unsupported_units: [1], empty_units: [2],
      limitations: [
        'Page 2 could not be read by OCR: the local OCR engine is unavailable.',
        'Page 3 could not be read by OCR: no text was detected.',
        'x'.repeat(200),
      ],
    },
  });
  expect(notice).toContain('1 of 3 pages extracted');
  expect(notice).toContain('Some content could not be read.');
  expect(notice).toContain('Page 2 could not be read by OCR');
  expect(notice).toContain('Page 3 could not be read by OCR');
  expect(notice).toContain('Answers may omit material.');
  expect(notice).not.toContain('xxxx');
});

it('shows OCR verification notes for extracted images and generic non-OCR partial coverage', () => {
  const ocr = documentNotice({
    ...base, type: 'PNG', name: 'scan.png', status: 'partial',
    coverage: {
      unit_type: 'document', unit_count: 1, extracted_units: [0], unsupported_units: [], empty_units: [],
      limitations: ['OCR text was extracted from this image; verify accuracy against the original.'],
    },
  });
  expect(ocr).toContain('1 of 1 documents extracted');
  expect(ocr).toContain('OCR text was extracted from this image');
  const generic = documentNotice({
    ...base, status: 'partial',
    coverage: { unit_type: 'page', unit_count: 2, extracted_units: [0], limitations: [] },
  });
  expect(generic).toBe('Partial index (1 of 2 pages extracted). Some content could not be read. Answers may omit material.');
  expect(documentNotice({ ...base, status: 'partial', error: 'Explicit warning' })).toBe('Explicit warning');
});
