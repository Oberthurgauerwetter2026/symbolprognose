import { z } from 'zod';

const httpsUrl = z.string().trim().max(500).url().startsWith('https://');
const imageUrl = z.union([httpsUrl, z.string().regex(/^\/__l5e\/assets-v1\/[\w\-/\.]+$/)]);
export const partnerSchema = z.object({
  name: z.string().trim().min(1, 'Name fehlt').max(100),
  url: httpsUrl,
  image_url: imageUrl,
});
export const partnersSchema = z.object({
  title: z.string().trim().max(160),
  instagram_url: z.union([z.literal(''), httpsUrl]),
  items: z.array(partnerSchema).max(40),
});
export type Partner = z.infer<typeof partnerSchema>;
export type Partners = z.infer<typeof partnersSchema>;

/** Empty/unavailable content never invents partners or external link destinations. */
export function storedPartners(value: unknown): Partners {
  const parsed = partnersSchema.safeParse(value);
  return parsed.success ? parsed.data : { title: '', instagram_url: '', items: [] };
}