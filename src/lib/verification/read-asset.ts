import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { anthropicApiKey } from '@/lib/env';
import { IDENTIFY_MODEL } from './identify';
import type { SupportedImageType } from './analyze';

export const AssetReadSchema = z.object({
  kind: z
    .string()
    .describe('What the item is, in Georgian, 1–3 words, e.g. "ლეპტოპი", "საოფისე სკამი".'),
  brand: z.string().describe('Maker as printed or clearly recognisable. Empty if unsure.'),
  model: z
    .string()
    .describe('Model name/number as printed on the item or its plate. Empty if not visible.'),
  serial: z
    .string()
    .describe('Serial number or VIN exactly as printed (S/N, SN, VIN). Empty if not visible.'),
  condition: z
    .enum(['new', 'good', 'damaged', 'writeoff', 'unknown'])
    .describe(
      'Visible state of the item itself: new (packaging, film, unused), good (normal wear), ' +
        'damaged (cracks, broken parts, tears, heavy stains, dents), writeoff (broken beyond use). ' +
        'unknown when the photo shows only a label / plate or the item is not clearly visible.',
    ),
  damage: z
    .string()
    .describe('If damaged or writeoff: what is wrong, in Georgian, a few words. Otherwise empty.'),
});
export type AssetRead = z.infer<typeof AssetReadSchema>;

let client: Anthropic | undefined;

/**
 * One photo of a fixed asset (the item, or its label / rating plate): what it
 * is, its maker, model and serial. Only what can be seen; the counter checks it.
 */
export async function readAssetPhoto({
  image,
  mediaType,
}: {
  image: Buffer;
  mediaType: SupportedImageType;
}): Promise<AssetRead & { usage: { input_tokens: number; output_tokens: number } }> {
  client ??= new Anthropic({ apiKey: anthropicApiKey() });
  const response = await client.messages.parse({
    model: IDENTIFY_MODEL,
    max_tokens: 3000,
    system:
      'You read a phone photo of a company fixed asset (furniture, equipment, a vehicle, its label or rating plate) for an asset count. ' +
      'Copy brand, model and serial exactly as printed; never invent characters you cannot read. ' +
      'Leave a field empty when it is not visible or you are unsure. ' +
      'Judge condition only from what is visible; when in doubt between two states, choose the better one.',
    // Low effort: the counter waits at the shelf, and Sonnet 5.6 always thinks.
    output_config: { format: zodOutputFormat(AssetReadSchema), effort: 'low' },
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: { type: 'base64', media_type: mediaType, data: image.toString('base64') },
          },
          { type: 'text', text: 'Read this asset.' },
        ],
      },
    ],
  });
  if (response.stop_reason === 'refusal') throw new Error('მოდელმა ფოტოზე უარი თქვა.');
  if (!response.parsed_output) throw new Error('მოდელის პასუხი ვერ წავიკითხე.');
  return { ...response.parsed_output, usage: response.usage };
}
