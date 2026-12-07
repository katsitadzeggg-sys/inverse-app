import Link from 'next/link';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { CONDITION } from '@/lib/assets-result';
import PhotoGallery, { type GalleryItem } from './photo-gallery';
import Barcode from './barcode';

export const metadata = { title: 'ძირითადი საშუალება' };

type Check = {
  id: string;
  name: string;
  qty: number | null;
  brand: string | null;
  model: string | null;
  condition: string;
  responsible: string | null;
  serial: string | null;
  note: string | null;
  extra: Record<string, string> | null;
  checked_at: string;
  locations: { code: string; name: string | null } | null;
  stocktakes: { number: string; branch: string | null } | null;
};

const date = (iso: string) =>
  new Date(iso).toLocaleDateString('ka-GE', { day: '2-digit', month: '2-digit', year: 'numeric' });

/**
 * Where a fixed asset's QR sticker leads (app.inverse.ge/inv/FA-0012): its
 * card with the photos taken at the counts. Signed-in users of the asset's
 * company only — the proxy sends others to the login and back here, and every
 * read is limited to the user's own company (row-level security and an
 * explicit company filter), so one client's numbers never show another's.
 */
export default async function AssetCardPage({ params }: PageProps<'/inv/[code]'>) {
  const { code: raw } = await params;
  const code = decodeURIComponent(raw).trim();
  const { company } = await requireSession();
  const supabase = await createClient();
  const codes = [...new Set([code, code.toUpperCase()])];

  const [{ data: reg }, { data: checks }] = await Promise.all([
    supabase
      .from('asset_register')
      .select(
        'inv_no, name, room, responsible, serial, value, qty, brand, model, group_name, acquired_on, legal_entity, accounting_no, extra',
      )
      .eq('company_id', company.id)
      .in('inv_no', codes)
      .order('created_at', { ascending: false })
      .limit(1),
    supabase
      .from('asset_checks')
      .select(
        'id, name, qty, brand, model, condition, responsible, serial, note, extra, checked_at, locations (code, name), stocktakes (number, branch)',
      )
      .eq('company_id', company.id)
      .in('inv_no', codes)
      .order('checked_at', { ascending: false })
      .limit(10)
      .returns<Check[]>(),
  ]);

  const ids = (checks ?? []).map((c) => c.id);
  const { data: media } = ids.length
    ? await supabase
        .from('stocktake_media')
        .select('path, kind, poster_path, asset_check_id, created_at')
        .eq('company_id', company.id)
        .in('asset_check_id', ids)
        .order('created_at', { ascending: false })
        .limit(40)
    : { data: [] };
  const paths = (media ?? []).flatMap((m) =>
    [m.path as string, m.poster_path as string | null].filter((p): p is string => !!p),
  );
  const { data: signed } = paths.length
    ? await supabase.storage.from('stocktake-media').createSignedUrls(paths, 60 * 60)
    : { data: [] };
  const url = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));

  const r = reg?.[0];
  const last = checks?.[0];
  const name = r?.name ?? last?.name;

  if (!r && !last)
    return (
      <main className="theme-light grid min-h-dvh content-start gap-3 bg-paper p-6 text-ink">
        <h1 className="text-2xl font-semibold">{code}</h1>
        <p className="text-ink-soft">
          ეს ნომერი {company.name}-ის რეესტრში და დათვლებში არ მოიძებნა.
        </p>
        <Link href="/count" className="text-sm underline">
          აპში დაბრუნება
        </Link>
      </main>
    );

  const money = (v: unknown) =>
    v == null
      ? null
      : `${Number(v).toLocaleString('ka-GE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₾`;
  const facts: [string, string | null | undefined][] = [
    ['ოთახი / ზონა', last?.locations?.code ?? r?.room],
    ['პასუხისმგებელი', last?.responsible ?? r?.responsible],
    ['რაოდენობა', String(last?.qty ?? r?.qty ?? '') || null],
    ['ღირებულება', money(r?.value)],
    [
      'ბრენდი / მოდელი',
      [last?.brand ?? r?.brand, last?.model ?? r?.model].filter(Boolean).join(' · '),
    ],
    ['სერიული №', last?.serial ?? r?.serial],
    ['ბუღალტრული საინვენტარო №', r?.accounting_no],
    ['ჯგუფი', r?.group_name],
    ['შეძენის თარიღი', r?.acquired_on ? date(r.acquired_on) : null],
    ['იურიდიული პირი', r?.legal_entity],
    // The register's own extra columns (warranty, supplier, …), as they were named.
    // Values written during the count win over the register's.
    ...Object.entries({
      ...((r?.extra ?? {}) as Record<string, unknown>),
      ...(last?.extra ?? {}),
    }).map(([k, v]) => [k, String(v ?? '')] as [string, string]),
  ];
  const condTone: Record<string, string> = {
    new: 'bg-[#0f766e]/10 text-[#0f766e]',
    good: 'bg-[#1f7a4d]/10 text-[#1f7a4d]',
    damaged: 'bg-[#b45309]/10 text-[#b45309]',
    writeoff: 'bg-[#b42318]/10 text-[#b42318]',
  };
  const roomOf = new Map((checks ?? []).map((c) => [c.id, c.locations?.code ?? '']));
  const dateOf = new Map((checks ?? []).map((c) => [c.id, c.checked_at]));
  const gallery: GalleryItem[] = (media ?? [])
    .map((m) => {
      const src = url.get(m.path as string);
      if (!src) return null;
      const id = m.asset_check_id as string;
      return {
        src,
        poster: m.poster_path ? url.get(m.poster_path as string) : undefined,
        video: m.kind === 'video',
        caption: [date((m.created_at as string) ?? dateOf.get(id) ?? ''), roomOf.get(id)]
          .filter(Boolean)
          .join(' · '),
      } as GalleryItem;
    })
    .filter((x): x is GalleryItem => !!x);

  return (
    <main className="theme-light min-h-dvh bg-paper text-ink">
      <div className="mx-auto grid max-w-6xl gap-4 p-4 sm:p-6 lg:p-8">
        <nav className="flex flex-wrap items-center gap-2 text-sm">
          <Link
            href="/inv"
            className="rounded-full border border-rule-strong bg-paper-sunk px-4 py-2 font-medium hover:bg-paper"
          >
            ← რეესტრი
          </Link>
          <span className="text-ink-faint">{company.name} · ძირითადი საშუალება</span>
        </nav>

        <div className="grid items-start gap-4 lg:grid-cols-[1.1fr_1fr]">
          <PhotoGallery items={gallery} />

          <section className="grid gap-4 rounded-2xl border border-rule/60 bg-paper-sunk p-5">
            <div className="grid gap-1">
              <p className="text-sm font-semibold tracking-wide text-[#1f7a4d]">{code}</p>
              <h1 className="text-2xl font-semibold leading-snug">{name}</h1>
              {last && (
                <span
                  className={`mt-1 w-fit rounded-full px-3 py-1 text-sm font-semibold ${condTone[last.condition] ?? 'bg-paper text-ink'}`}
                >
                  {CONDITION[last.condition] ?? last.condition}
                </span>
              )}
            </div>
            <dl className="grid gap-x-6 gap-y-3 border-t border-rule/60 pt-4 text-sm sm:grid-cols-2">
              {facts
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="grid gap-0.5">
                    <dt className="text-xs text-ink-faint">{k}</dt>
                    <dd className="font-medium">{v}</dd>
                  </div>
                ))}
            </dl>
            <div className="border-t border-rule/60 pt-4">
              <p className="mb-1 text-xs text-ink-faint">შტრიხკოდი</p>
              <Barcode code={code} />
            </div>
            {last?.note && (
              <p className="rounded-xl bg-paper px-3 py-2 text-sm">
                <span className="text-xs text-ink-faint">შენიშვნა: </span>
                {last.note}
              </p>
            )}
            <div className="grid gap-1 border-t border-rule/60 pt-4">
              <p className="text-xs font-semibold text-ink-faint">დათვლები</p>
              {(checks ?? []).length ? (
                <ul className="grid gap-1 text-sm">
                  {(checks ?? []).map((c) => (
                    <li key={c.id} className="flex flex-wrap justify-between gap-2">
                      <span>
                        {date(c.checked_at)} · {c.locations?.code ?? '—'}
                      </span>
                      <span className="text-ink-soft">
                        {c.stocktakes ? `${c.stocktakes.branch ?? ''} ${c.stocktakes.number}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-soft">ჯერ არ დათვლილა.</p>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
