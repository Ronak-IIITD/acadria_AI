import { mutationGeneric, queryGeneric, type MutationBuilder, type QueryBuilder, type DataModelFromSchemaDefinition } from 'convex/server';
import { geometry } from './annotation';
import type schema from './schema';
import { v } from 'convex/values';

type DataModel = DataModelFromSchemaDefinition<typeof schema>;
const mutation: MutationBuilder<DataModel, 'public'> = mutationGeneric;
const query: QueryBuilder<DataModel, 'public'> = queryGeneric;

export const create = mutation({
  args: {
    documentId: v.string(),
    content: v.string(),
    color: v.optional(v.string()),
    pageNumber: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error('Unauthorized');
    }

    const color = args.color || 'yellow';
    const highlightId = await ctx.db.insert('highlights', {
      userId: identity.subject,
      documentId: args.documentId,
      content: args.content,
      color,
      pageNumber: args.pageNumber,
      createdAt: Date.now(),
    });

    return highlightId;
  },
});

export const list = query({
  args: {
    documentId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error('Unauthorized');
    }

    if (!args.documentId) {
      return [];
    }

    return await ctx.db
      .query('highlights')
      .withIndex('by_user_document', (q) =>
        q.eq('userId', identity.subject).eq('documentId', args.documentId!)
      )
      .order('desc')
      .collect();
  },
});

export const summary = query({
  args: {
    documentId: v.string(),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error('Unauthorized');
    }

    const highlights = await ctx.db
      .query('highlights')
      .withIndex('by_user_document', (q) =>
        q.eq('userId', identity.subject).eq('documentId', args.documentId)
      )
      .order('desc')
      .collect();

    const byColor: Record<string, typeof highlights> = Object.create(null);
    let total = 0;
    for (const h of highlights) {
      if (!h.content || (h.geometry && h.geometry.type !== 'highlight')) continue;
      total++;
      const color = h.color || 'yellow';
      if (!byColor[color]) {
        byColor[color] = [];
      }
      byColor[color].push(h);
    }

    return {
      total,
      byColor,
    };
  },
});

export const remove = mutation({
  args: {
    highlightId: v.id('highlights'),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error('Unauthorized');
    }

    const highlight = await ctx.db.get(args.highlightId);
    if (!highlight || highlight.userId !== identity.subject) {
      throw new Error('Not found');
    }

    await ctx.db.delete(args.highlightId);
    return true;
  },
});

const pageArgs = { documentId: v.string(), pageNumber: v.number() };

export const page = query({
  args: pageArgs,
  handler: async (ctx, { documentId, pageNumber }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error('Unauthorized');
    const rows = await ctx.db.query('highlights').withIndex('by_page', q =>
      q.eq('userId', identity.subject).eq('documentId', documentId).eq('pageNumber', pageNumber)
    ).collect();
    // Older highlights lack geometry. They remain accessible in the text summary.
    return rows.flatMap(row => row.geometry ? [{
      ...row.geometry, text: row.content, color: row.color, pageNumber,
    }] : []);
  },
});

const normalized = (x: number) => Number.isFinite(x) && x >= 0 && x <= 1;
const validPoint = ({ x, y }: { x: number; y: number }) => normalized(x) && normalized(y);

export const editPage = mutation({
  args: {
    ...pageArgs,
    add: v.optional(v.object({ geometry, text: v.string(), color: v.string() })),
    remove: v.array(v.string()),
  },
  handler: async (ctx, { documentId, pageNumber, add, remove }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error('Unauthorized');
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) throw new Error('Invalid page');
    const userId = identity.subject;
    // Apply only the caller's explicit edits. A second tab's new marks survive.
    if (remove.length) {
      const ids = new Set(remove);
      const rows = await ctx.db.query('highlights').withIndex('by_page', q =>
        q.eq('userId', userId).eq('documentId', documentId).eq('pageNumber', pageNumber)
      ).collect();
      for (const row of rows) {
        if (row.geometry && ids.has(row.geometry.id)) await ctx.db.delete(row._id);
      }
    }
    if (add) {
      const mark = add.geometry;
      if (!mark.id || mark.id.length > 128 || add.text.length > 32_000 ||
          !/^#[0-9a-f]{6}$/i.test(add.color) || !validPoint(mark.position) ||
          (mark.points && (mark.points.length > 5000 || !mark.points.every(validPoint))) ||
          (mark.rects && (mark.rects.length > 512 || mark.rects.some(rect =>
            !validPoint(rect.position) || !normalized(rect.width) || !normalized(rect.height)))) ||
          (mark.width !== undefined && !normalized(mark.width)) ||
          (mark.height !== undefined && !normalized(mark.height)) ||
          (mark.strokeWidth !== undefined && !(mark.strokeWidth > 0 && mark.strokeWidth <= 20))) {
        throw new Error('Invalid annotation');
      }
      await ctx.db.insert('highlights', {
        userId, documentId, pageNumber, geometry: mark, content: add.text,
        color: add.color, createdAt: Date.now(),
      });
    }
  },
});

// Deletion is idempotent. Return whether another bounded batch may remain.
export const purgeDocument = mutation({
  args: { documentId: v.string() },
  handler: async (ctx, { documentId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error('Unauthorized');
    const rows = await ctx.db.query('highlights').withIndex('by_user_document', q =>
      q.eq('userId', identity.subject).eq('documentId', documentId)
    ).take(32);
    for (const row of rows) await ctx.db.delete(row._id);
    return rows.length === 32;
  },
});
