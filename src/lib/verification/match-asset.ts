import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { anthropicApiKey } from '@/lib/env';
import { IDENTIFY_MODEL } from './identify';
import type { SupportedImageType } from './analyze';

export const AssetMatchSchema = z.object({
  verdict: z
    .enum(['match', 'mismatch', 'unsure'])
    .describe(
      'match: the photos show the kind of item the register line describes (brand too, when both are visible). ' +
        'mismatch: clearly a different kind of item, or a clearly different brand. ' +
        'unsure: the item is not visible enough to tell.',
    ),
  seen: z
    .string()
    .describe('What the photos show, in Georgian, a few words, with brand if visible.'),
  brand: z.string().describe('Brand visible on the item or its label. Empty if none.'),
  model: z.string().describe('Model visible on the item or its label. Empty if none.'),
  reason: z
    .string()
    .describe('For mismatch: what differs, in Georgian, one short sentence. Otherwise empty.'),
});
export type AssetMatch = z.infer<typeof AssetMatchSchema>;

let client: Anthropic | undefined;

/**
 * Do these photos show the asset the register says? Kind and brand only —
 * the counter decides; this only warns.
 */
export async function matchAssetPhotos({
  images,
  expected,
}: {
  images: { data: Buffer; mediaType: SupportedImageType }[];
  expected: string;
}): Promise<AssetMatch & { usage: { input_tokens: number; output_tokens: number } }> {
  client ??= new Anthropic({ apiKey: anthropicApiKey() });
  const response = await client.messages.parse({
    model: IDENTIFY_MODEL,
    max_tokens: 3000,
    system:
      'You check photos taken during a fixed-asset count against the register line the label points to. ' +
      'Register names are short and informal (e.g. "HP Monitors", "სავარძელი ბადის ზედაპირით"); ' +
      'judge the kind of item and, when both are visible, the brand. Colour, size words and wear do not make a mismatch. ' +
      'Never invent text you cannot read.',
    // Low effort: the counter waits at the shelf, and Sonnet 5.6 always thinks.
    output_config: { format: zodOutputFormat(AssetMatchSchema), effort: 'low' },
    messages: [
      {
        role: 'user',
        content: [
          ...images.map((i) => ({
            type: 'image' as const,
            source: {
              type: 'base64' as const,
              media_type: i.mediaType,
              data: i.data.toString('base64'),
            },
          })),
          { type: 'text', text: `Register line: ${expected}` },
        ],
      },
    ],
  });
  if (response.stop_reason === 'refusal') throw new Error('მოდელმა ფოტოზე უარი თქვა.');
  if (!response.parsed_output) throw new Error('მოდელის პასუხი ვერ წავიკითხე.');
  return { ...response.parsed_output, usage: response.usage };
}
