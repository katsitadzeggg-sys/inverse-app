import { aiCost } from './ai-usage.ts';

/** A row of platform_ai_costs (0107). */
export type AiCostRow = {
  company_id: string;
  month: string;
  source: string;
  model: string | null;
  calls: number;
  products: number;
  input_tokens: number;
  output_tokens: number;
};
export type AiMonth = {
  company_id: string;
  month: string;
  checks: number;
  products: number;
  /** USD: photo checks, and the rest (assistant, product recognition). */
  checkUsd: number;
  otherUsd: number;
};

/** One line per client and month, newest month first, the dearest client first. */
export function aiMonths(rows: AiCostRow[]): AiMonth[] {
  const m = new Map<string, AiMonth>();
  for (const r of rows) {
    const k = `${r.month}|${r.company_id}`;
    const v = m.get(k) ?? {
      company_id: r.company_id,
      month: r.month,
      checks: 0,
      products: 0,
      checkUsd: 0,
      otherUsd: 0,
    };
    const usd = aiCost(r.model ?? '', Number(r.input_tokens), Number(r.output_tokens));
    if (r.source === 'check') {
      v.checks += r.calls;
      v.products += r.products;
      v.checkUsd += usd;
    } else v.otherUsd += usd;
    m.set(k, v);
  }
  return [...m.values()].sort(
    (a, b) => b.month.localeCompare(a.month) || b.checkUsd + b.otherUsd - (a.checkUsd + a.otherUsd),
  );
}
