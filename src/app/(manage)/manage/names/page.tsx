import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import NameActions from './name-actions';

export const metadata = { title: 'სახელები შესამოწმებლად' };

type Flag = {
  id: string;
  created_at: string;
  product: { name: string; barcode: string | null; sku: string; alt_name: string | null } | null;
  stocktake: { number: string | null; branch: string | null } | null;
};
type LogRow = {
  upload_id: string | null;
  stocktake_id: string | null;
  changed_at: string;
  old_name: string;
  new_name: string;
  reverted_at: string | null;
};

const when = (d: string) =>
  new Date(d).toLocaleString('ka-GE', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Tbilisi',
  });

/**
 * Product names to check (Giorgi, 16.12): counters' "the name does not match
 * the item" flags, and every book upload's renames with "put them back".
 */
export default async function NamesPage() {
  const { company, profile } = await requireSession();
  const manager = profile.role === 'owner' || profile.role === 'admin';
  const supabase = await createClient();
  const [{ data: flags, error: fe }, { data: log }, { data: sts }] = await Promise.all([
    supabase
      .from('product_name_flags')
      .select(
        'id, created_at, product:products(name, barcode, sku, alt_name), stocktake:stocktakes(number, branch)',
      )
      .eq('company_id', company.id)
      .is('resolved_at', null)
      .order('created_at', { ascending: false })
      .limit(300),
    supabase
      .from('product_name_log')
      .select('upload_id, stocktake_id, changed_at, old_name, new_name, reverted_at')
      .eq('company_id', company.id)
      .order('changed_at', { ascending: false })
      .limit(5000),
    supabase.from('stocktakes').select('id, number, branch').eq('company_id', company.id),
  ]);
  if (fe)
    return (
      <div className="mx-auto max-w-3xl p-4 text-sm text-ink-soft">
        ეს გვერდი მიგრაცია 0089-ის გაშვების შემდეგ ჩაირთვება.
      </div>
    );
  const stName = new Map(
    (sts ?? []).map((s) => [s.id as string, `${s.number ?? ''} ${s.branch ?? ''}`.trim()]),
  );
  const uploads = new Map<
    string,
    { at: string; st: string; n: number; open: number; ex: LogRow[] }
  >();
  for (const l of (log ?? []) as LogRow[]) {
    const k = l.upload_id ?? `${l.stocktake_id}-${l.changed_at.slice(0, 16)}`;
    const u = uploads.get(k) ?? {
      at: l.changed_at,
      st: stName.get(l.stocktake_id ?? '') ?? '',
      n: 0,
      open: 0,
      ex: [],
    };
    u.n++;
    if (!l.reverted_at) u.open++;
    if (u.ex.length < 4) u.ex.push(l);
    uploads.set(k, u);
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-4">
      <h1 className="text-xl font-semibold">სახელები შესამოწმებლად</h1>

      <section className="grid gap-2">
        <h2 className="font-semibold">⚠ მთვლელებმა მონიშნეს ({(flags ?? []).length})</h2>
        <p className="text-sm text-ink-faint">
          სახელი ნივთს არ ემთხვევა. ჩაასწორე ბუღალტრულ პროგრამაში (ბალანსში) — შემდეგი ნაშთის
          ატვირთვა აქაც გაასწორებს.
        </p>
        {(flags ?? []).length === 0 ? (
          <p className="text-sm text-ink-soft">ჯერ არაფერია.</p>
        ) : (
          <ul className="divide-y divide-rule/60 rounded-control border border-rule/70">
            {((flags ?? []) as unknown as Flag[]).map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{f.product?.name}</span>
                  <span className="block text-xs text-ink-faint tabular-nums">
                    {f.product?.barcode ?? f.product?.sku}
                    {f.product?.alt_name && ` · ${f.product.alt_name}`}
                    {' · '}
                    {f.stocktake?.branch ?? ''} · {when(f.created_at)}
                  </span>
                </span>
                {manager && <NameActions flagId={f.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-2">
        <h2 className="font-semibold">ნაშთის ატვირთვით შეცვლილი სახელები</h2>
        {uploads.size === 0 ? (
          <p className="text-sm text-ink-soft">ჯერ არაფერია.</p>
        ) : (
          <ul className="grid gap-2">
            {[...uploads.entries()].slice(0, 30).map(([k, u]) => (
              <li key={k} className="grid gap-1 rounded-control border border-rule/70 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{when(u.at)}</span>
                  <span className="text-ink-soft">{u.st}</span>
                  <span>· {u.n} სახელი</span>
                  {u.open < u.n && <span className="text-match">· დაბრუნდა {u.n - u.open}</span>}
                  {manager && u.open > 0 && k.length === 36 && (
                    <span className="ml-auto">
                      <NameActions uploadId={k} count={u.open} />
                    </span>
                  )}
                </div>
                {u.ex.map((x, i) => (
                  <p key={i} className="text-xs text-ink-soft">
                    {x.old_name} → <b className="text-ink">{x.new_name}</b>
                  </p>
                ))}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
