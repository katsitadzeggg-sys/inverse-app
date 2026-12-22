import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { anthropicApiKey } from '@/lib/env';
import { IDENTIFY_MODEL } from './identify';

export const ShelfFillSchema = z.object({
  fill_pct: z
    .number()
    .int()
    .min(0)
    .max(100)
    .describe('How much of the shelf space is taken by goods, 0 (empty) to 100 (no room left).'),
  sure: z
    .boolean()
    .describe('False when the photo does not show the whole shelf clearly enough to judge.'),
});
export type ShelfFill = z.infer<typeof ShelfFillSchema>;

let client: Anthropic | undefined;

/**
 * 📊 How full a shelf is, from the photo taken at putaway (Giorgi, 23.12).
 * A rough share of the shelf's room taken by goods — the same look a
 * receiver gives a shelf — not a count.
 */
export async function estimateShelfFill(
  image: Buffer,
): Promise<ShelfFill & { usage: { input_tokens: number; output_tokens: number } }> {
  client ??= new Anthropic({ apiKey: anthropicApiKey() });
  const response = await client.messages.parse({
    model: IDENTIFY_MODEL,
    max_tokens: 2000,
    system:
      'You look at a phone photo of one warehouse or store shelf, taken right after goods were put on it. ' +
      'Judge how much of the shelf space (width × depth × height up to the next shelf) is taken by goods. ' +
      '0 = empty, 50 = half the room is free, 100 = nothing more fits. Round to the nearest 10.',
    // Low effort: the receiver is still at the shelf.
    output_config: { format: zodOutputFormat(ShelfFillSchema), effort: 'low' },
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: { type: 'base64', media_type: 'image/jpeg', data: image.toString('base64') },
          },
          { type: 'text', text: 'How full is this shelf?' },
        ],
      },
    ],
  });
  if (response.stop_reason === 'refusal') throw new Error('მოდელმა ფოტოზე უარი თქვა.');
  if (!response.parsed_output) throw new Error('მოდელის პასუხი ვერ წავიკითხე.');
  return { ...response.parsed_output, usage: response.usage };
}
