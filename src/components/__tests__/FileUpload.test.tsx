import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import FileUpload from '../FileUpload';
import { uploadDocumentsToBackend } from '../../services/uploadService';

vi.mock('../../services/uploadService', () => ({ uploadDocumentsToBackend: vi.fn() }));
const upload = vi.mocked(uploadDocumentsToBackend);

beforeEach(() => vi.clearAllMocks());

it('waits for indexing and uses server document IDs, including duplicate filenames', async () => {
  let finish!: (value: any) => void;
  upload.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  upload.mockResolvedValueOnce({ documents: [{ filename: 'notes.txt', document_id: 'server-b', status: 'success' }], successful: 1, failed: 0, total: 1, batch_id: 'b' });
  const onFilesAdded = vi.fn();
  const { container } = render(<FileUpload onFilesAdded={onFilesAdded} />);
  fireEvent.change(container.querySelector('input[type=file]')!, {
    target: { files: [new File(['first'], 'notes.txt'), new File(['second'], 'notes.txt')] },
  });
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  expect(onFilesAdded).not.toHaveBeenCalled();
  await act(async () => finish({ documents: [{ filename: 'notes.txt', document_id: 'server-a', status: 'success' }], successful: 1 }));
  await waitFor(() => expect(onFilesAdded).toHaveBeenCalledTimes(1));
  const files = onFilesAdded.mock.calls[0][0];
  expect(files.map((file: { id: string }) => file.id)).toEqual(['server-a', 'server-b']);
  expect(files.map((file: { content: string }) => atob(file.content))).toEqual(['first', 'second']);
});

it('does not add a document when backend indexing fails', async () => {
  upload.mockRejectedValueOnce(new Error('Upload failed'));
  const onFilesAdded = vi.fn();
  const { container, findByText } = render(<FileUpload onFilesAdded={onFilesAdded} />);
  fireEvent.change(container.querySelector('input[type=file]')!, {
    target: { files: [new File(['notes'], 'notes.txt')] },
  });
  expect(await findByText('Upload failed')).toBeInTheDocument();
  expect(onFilesAdded).not.toHaveBeenCalled();
});
