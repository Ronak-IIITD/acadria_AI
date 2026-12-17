import { expect, it } from 'vitest';
import { editPage, page, purgeDocument } from '../../../convex/highlights';

interface IndexFilter { eq(key: string, value: unknown): IndexFilter }

// Exercise the registered Convex handlers with a synthetic, index-aware store.
function store() {
  let subject: string | null = 'student-a';
  const records = new Map<number, Record<string, unknown>>();
  let sequence = 0;
  const context = {
    auth: { getUserIdentity: async () => subject && { subject } },
    db: {
      query: () => ({
        withIndex: (_name: string, select: (index: IndexFilter) => unknown) => {
          let rows = [...records.values()];
          const indexFilter = {
            eq(key: string, value: unknown) {
              rows = rows.filter(row => row[key] === value);
              return this;
            },
          };
          select(indexFilter);
          return { collect: async () => rows, take: async (n: number) => rows.slice(0, n) };
        },
      }),
      insert: async (_table: string, row: Record<string, unknown>) => {
        records.set(++sequence, { ...row, _id: sequence });
      },
      delete: async (id: number) => records.delete(id),
    },
  };
  const invoke = (fn: unknown, args: unknown) =>
    (fn as { _handler: (ctx: typeof context, args: unknown) => Promise<unknown> })._handler(context, args);
  return { invoke, as: (user: string | null) => { subject = user; } };
}

const scope = { documentId: 'synthetic', pageNumber: 1 };
const add = {
  text: 'Note', color: '#112233',
  geometry: { type: 'text', position: { x: 0.1, y: 0.5 }, id: 'mark-1' },
};

it('scopes annotation saves, erasures and document purges to the Clerk subject', async () => {
  const db = store();
  for (const user of ['student-a', 'student-b']) {
    db.as(user);
    for (const pageNumber of [1, 2]) await db.invoke(editPage, { ...scope, pageNumber, add, remove: [] });
  }
  db.as('student-a');
  expect(await db.invoke(page, scope)).toEqual([{
    ...add.geometry, text: add.text, color: add.color, pageNumber: 1,
  }]);
  await db.invoke(editPage, { ...scope, remove: ['mark-1'] });
  expect(await db.invoke(page, scope)).toEqual([]);
  expect(await db.invoke(page, { ...scope, pageNumber: 2 })).toHaveLength(1);
  await db.invoke(purgeDocument, { documentId: scope.documentId });
  expect(await db.invoke(page, { ...scope, pageNumber: 2 })).toEqual([]);
  db.as('student-b');
  expect(await db.invoke(page, scope)).toHaveLength(1);
  expect(await db.invoke(page, { ...scope, pageNumber: 2 })).toHaveLength(1);
});

it('requires authentication and rejects invalid geometry', async () => {
  const db = store();
  await expect(db.invoke(editPage, {
    ...scope, remove: [], add: { ...add, geometry: { ...add.geometry, position: { x: -1, y: 0 } } },
  })).rejects.toThrow('Invalid annotation');
  db.as(null);
  for (const fn of [page, editPage, purgeDocument]) await expect(db.invoke(fn, scope)).rejects.toThrow('Unauthorized');
});
