import { defineSchema, defineTable } from 'convex/server';
import { geometry } from './annotation';
import { v } from 'convex/values';

export default defineSchema({
  highlights: defineTable({
    userId: v.string(),
    documentId: v.string(),
    content: v.string(),
    color: v.string(),
    pageNumber: v.optional(v.number()),
    geometry: v.optional(geometry),
    createdAt: v.number(),
  }).index('by_user_document', ['userId', 'documentId'])
    .index('by_page', ['userId', 'documentId', 'pageNumber'])
});
