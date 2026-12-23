import type { StudyFile } from '../types';

export const canStudy = (file: StudyFile) =>
  file.status === undefined || file.status === 'ready' || file.status === 'partial';

export function documentNotice(file: StudyFile) {
  if (file.status === 'partial') {
    const c = file.coverage;
    const units = c?.unit_count ? ` (${c.extracted_units.length} of ${c.unit_count} ${c.unit_type}s extracted)` : '';
    const missing = c ? Math.max(0, c.unit_count - c.extracted_units.length) : 0;
    const ocr = (c?.limitations ?? [])
      .filter(note => /OCR|could not be read|unreadable/i.test(note))
      .slice(0, 2)
      .map(note => note.length > 180 ? `${note.slice(0, 179)}…` : note);
    const warnings = [
      missing > 0 ? 'Some content could not be read.' : '',
      ...ocr,
    ].filter(Boolean).join(' ');
    return file.error || `Partial index${units}. ${warnings ? `${warnings} ` : ''}Answers may omit material.`;
  }
  if (file.status === 'failed') return file.error || 'Indexing failed. Try uploading again.';
  if (!canStudy(file)) return 'Indexing in progress. Reload to check again.';
  return null;
}
