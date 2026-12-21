type ReaderData = { page: number; bookmarks: number[] };

function prefix(owner: string, documentId?: string) {
  const account = `reader:v1:${JSON.stringify(owner)}:`;
  return documentId === undefined ? account : `${account}${JSON.stringify(documentId)}:`;
}

export function readerKey(owner: string | undefined, documentId: string, version?: string) {
  if (!owner?.trim() || !documentId.trim() || !version?.trim()) return null;
  return prefix(owner, documentId) + JSON.stringify(version);
}

function isPage(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function loadReaderData(key: string | null): ReaderData {
  const empty = { page: 1, bookmarks: [] };
  if (!key) return empty;
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null');
    return {
      page: isPage(data?.page) ? data.page : 1,
      bookmarks: Array.isArray(data?.bookmarks) ? [...new Set<number>(data.bookmarks.filter(isPage))] : [],
    };
  } catch {
    return empty;
  }
}

export function saveReaderData(key: string, { page, bookmarks }: ReaderData) {
  try {
    localStorage.setItem(key, JSON.stringify({ page, bookmarks }));
    return true;
  } catch {
    return false;
  }
}

export function clearReaderData(owner: string, documentId?: string): void {
  if (!owner?.trim()) return;
  const scope = prefix(owner, documentId);
  try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key?.startsWith(scope)) localStorage.removeItem(key);
    }
  } catch {
    console.warn('Browser storage was unavailable during reader cleanup.');
  }
}
