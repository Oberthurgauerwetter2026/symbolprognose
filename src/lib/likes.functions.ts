import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { LIKE_TYPES, type LikeType } from './likes';

const type = z.enum(LIKE_TYPES);

export const getLikes = createServerFn({ method: 'GET' })
  .inputValidator((input: unknown) => z.object({ type, visitor: z.string().uuid().nullable() }).parse(input))
  .handler(async ({ data }) => {
    const { readLikes } = await import('./likes.server');
    return readLikes(data.type, data.visitor);
  });

export const setLike = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ type, id: z.string().uuid(), visitor: z.string().uuid(), on: z.boolean() }).parse(input))
  .handler(async ({ data }) => {
    const { writeLike } = await import('./likes.server');
    await writeLike(data.type, data.id, data.visitor, data.on);
    return { ok: true };
  });

export const likesQuery = (kind: LikeType, visitor: string | null) => queryOptions({ queryKey: ['likes', kind, visitor ?? 'none'], queryFn: () => getLikes({ data: { type: kind, visitor } }), staleTime: 30_000 });
