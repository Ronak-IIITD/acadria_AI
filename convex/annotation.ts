import { v } from 'convex/values';

const point = v.object({ x: v.number(), y: v.number() });
export const geometry = v.object({
  id: v.string(),
  type: v.union(v.literal('drawing'), v.literal('highlight'), v.literal('text')),
  position: point,
  width: v.optional(v.number()),
  height: v.optional(v.number()),
  strokeWidth: v.optional(v.number()),
  points: v.optional(v.array(point)),
  rects: v.optional(v.array(v.object({ position: point, width: v.number(), height: v.number() }))),
});
