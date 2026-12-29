import Link from 'next/link';
import { reviewNumber } from '@/lib/review-number';
import type { createClient } from '@/lib/supabase/server';
import type { Stocktake } from '@/types/database';

type Sb = Awaited<ReturnType<typeof createClient>>;
type Form = { id: string; kind: 'missed' | 'review'; left: number | null; nth: number | null };

/** The open forms of this stocktake's warehouse that this person may count in. */
export async function pinnedForms(supabase: Sb, st: Stocktake): Promise<Form[]> {
  if (!st.cycle_id) return [];
  const { data } = await supabase
    .from('stocktakes')
    .select('id, form_kind, status, created_at')
    .eq('cycle_id', st.cycle_id)
    .eq('kind', st.kind)
    .is('archived_at', null)
    .not('form_kind', 'is', null)
    .order('created_at', { ascending: false })
    .returns<
      { id: string; form_kind: 'missed' | 'review'; status: string; created_at: string }[]
    >();
  const all = data ?? [];
  const forms = await Promise.all(
    all
      .filter((f) => f.status === 'open')
      .map(async (f): Promise<Form | null> => {
        const { data: allowed } = await supabase.rpc('can_count_in', { p_stocktake: f.id });
        if (allowed === false) return null;
        const { data: list, error } = await supabase.rpc(
          f.form_kind === 'review' ? 'review_list' : 'missed_list',
          { p_stocktake: f.id },
        );
        const left = error
          ? null
          : ((list ?? []) as { found: boolean }[]).filter((x) => !x.found).length;
        return { id: f.id, kind: f.form_kind, left, nth: reviewNumber(all, f.id) };
      }),
  );
  return forms.filter((f): f is Form => !!f);
}

/** The stocktake a form belongs to, when this person can open it. */
export async function parentOf(supabase: Sb, form: Stocktake): Promise<string | null> {
  if (!form.cycle_id) return null;
  const { data } = await supabase
    .from('stocktakes')
    .select('id')
    .eq('cycle_id', form.cycle_id)
    .eq('kind', form.kind)
    .eq('status', 'open')
    .is('archived_at', null)
    .is('form_kind', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string }>();
  if (!data) return null;
  const { data: allowed } = await supabase.rpc('can_count_in', { p_stocktake: data.id });
  return allowed === false ? null : data.id;
}

/** 📌 On top of the stocktake: what is still to be found or counted again. */
export function PinnedForms({ forms }: { forms: Form[] }) {
  if (!forms.length) return null;
  return (
    <div className="grid gap-2">
      {forms.map((f) => (
        <Link
          key={f.id}
          href={`/count/${f.id}`}
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-control border-2 border-review bg-[#fff7e6] px-4 py-4"
        >
          <span className="text-lg font-semibold">
            📌 {f.kind === 'missed' ? 'გამორჩენილი' : `გადასამოწმებელი${f.nth ? ` ${f.nth}` : ''}`}
          </span>
          <span className="font-semibold text-review">
            {f.left == null
              ? 'გახსნა'
              : f.left
                ? `${f.kind === 'missed' ? 'საძებნია' : 'დარჩა'} ${f.left}`
                : f.kind === 'missed'
                  ? '✓ ყველა ნაპოვნია'
                  : '✓ ყველა შემოწმებულია'}{' '}
            →
          </span>
        </Link>
      ))}
    </div>
  );
}
