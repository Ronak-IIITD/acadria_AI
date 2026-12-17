import type { StudyFile } from '../types';

export const canStudy = (file: StudyFile) =>
  file.status === undefined || file.status === 'ready' || file.status === 'partial';

export function documentNotice(file: StudyFile) {
  if (file.status === 'partial') {
    const c = file.coverage;
    const units = c?.unit_count ? ` (${c.extracted_units.length} of ${c.unit_count} ${c.unit_type}s extracted)` : '';
    return file.error || `Partial index${units}. Answers may omit material.`;
  }
  if (file.status === 'failed') return file.error || 'Indexing failed. Try uploading again.';
  if (!canStudy(file)) return 'Indexing in progress. Reload to check again.';
  return null;
}
