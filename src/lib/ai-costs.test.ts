import test from 'node:test';
import assert from 'node:assert/strict';
import { aiMonths } from './ai-costs.ts';

const row = (
  company_id: string,
  month: string,
  source: string,
  model: string,
  i: number,
  o: number,
) => ({
  company_id,
  month,
  source,
  model,
  calls: 1,
  products: source === 'check' ? 10 : 0,
  input_tokens: i,
  output_tokens: o,
});

test('checks and the rest are apart, by client and month', () => {
  const m = aiMonths([
    row('a', '2026-11-01', 'check', 'claude-opus-5-5', 1e6, 0),
    row('b', '2026-12-01', 'check', 'claude-opus-5-5', 0, 1e5),
    row('b', '2026-12-01', 'identify', 'claude-sonnet-5-5', 1e6, 0),
  ]);
  assert.deepEqual(
    m.map((x) => [x.company_id, x.checks, x.products, x.checkUsd, x.otherUsd]),
    [
      ['b', 1, 10, 2, 2],
      ['a', 1, 10, 4, 0],
    ],
  );
});
