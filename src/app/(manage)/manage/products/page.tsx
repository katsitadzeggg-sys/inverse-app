import Link from 'next/link';
import type { ReactNode } from 'react';
import { findProducts } from '@/app/(count)/count/actions';
import MediaGallery from '@/components/media-gallery';
import { Card, EmptyState } from '@/components/ui';
import { ddmmyyyy } from '@/lib/putaway';
import { requireSession } from '@/lib/session';
import { when } from '@/lib/when';
import { Found } from '../archive/history';
import { loadProduct, type ProductData } from './load';

export const metadata = { title: 'პროდუქტი' };

const VIEWS = {
  all: 'ყველა',
  moves: 'მოძრაობა',
  counts: 'აღწერები',
  putaway: 'დადება',
  expiry: 'ვადა',
  photos: 'ფოტოები',
} as const;
type View = keyof typeof VIEWS;

const q = (v: number) =>
  Number(v).toLocaleString('en-US', { maximumFractionDigits: 3, useGrouping: false });
const signed = (v: number) => (v > 0 ? `+${q(v)}` : q(v));
const time = (t: string) =>
  when(t, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
/** A day without an hour stays a day. */
const at = (t: string) => (t.length > 10 ? time(t) : t ? ddmmyyyy(t) : '—');

/**
 * One product and everything about it (Giorgi, 31.12): how its balance moved,
 * its counts, putaways, expiry dates and photos, with a filter on top.
 */
export default async function ProductsPage({ searchParams }: PageProps<'/manage/products'>) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string).trim() : '');
  const code = one('sku');
  const pid = one('pid');
  const view: View = one('v') in VIEWS ? (one('v') as View) : 'all';
  const { company } = await requireSession();
  const hits = code ? await findProducts(code) : [];
  const id = hits.find((h) => h.id === pid)?.id ?? (hits.length === 1 ? hits[0]!.id : null);
  const data = id ? await loadProduct(company.id, id) : null;
  const href = (v: View, p = id ?? '') =>
    `/manage/products?${new URLSearchParams({ sku: code, pid: p, ...(v === 'all' ? {} : { v }) })}`;

  return (
    <div className="grid gap-4">
      <Card title="პროდუქტი" tone="blue">
        <form className="flex flex-wrap items-center gap-2">
          <input
            key={code}
            name="sku"
            type="search"
            defaultValue={code}
            placeholder="SKU, ბარკოდი ან სახელი"
            aria-label="პროდუქტის ძებნა"
            className="min-w-0 flex-1 rounded-control border border-rule-strong bg-paper-sunk px-4 py-2 text-base sm:max-w-md"
          />
          <button
            type="submit"
            className="btn-primary rounded-control px-5 py-2 text-base font-semibold"
          >
            ძებნა
          </button>
        </form>
        {code && !hits.length && <p className="mt-3">ასეთი პროდუქტი ვერ მოიძებნა: „{code}“.</p>}
        {!id && hits.length > 1 && (
          <ul className="mt-3 grid gap-1.5">
            {hits.map((h) => (
              <li key={h.id}>
                <Link
                  href={href('all', h.id)}
                  prefetch={false}
                  className="flex flex-wrap justify-between gap-x-4 rounded-control border border-rule-strong px-3 py-2"
                >
                  <span>{[h.name, h.variant].filter(Boolean).join(' ')}</span>
                  <span className="tabular-nums text-ink-soft">{h.barcode ?? h.sku}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {!code && (
          <p className="mt-3 text-sm text-ink-soft">
            ჩაწერეთ კოდი ან სახელი: ნახავთ მოძრაობას, აღწერებს, თაროზე დადებას, ვადებსა და ფოტოებს.
          </p>
        )}
      </Card>

      {data && (
        <>
          <Head data={data} />
          <nav aria-label="ფილტრი" className="flex flex-wrap gap-2">
            {(Object.keys(VIEWS) as View[]).map((v) => (
              <Link
                key={v}
                href={href(v)}
                prefetch={false}
                scroll={false}
                aria-current={v === view ? 'page' : undefined}
                className={`rounded-control border px-4 py-2 text-sm font-semibold whitespace-nowrap ${
                  v === view
                    ? 'border-[#23804f] bg-[#23804f] text-white'
                    : 'border-rule-strong bg-paper-sunk'
                }`}
              >
                {VIEWS[v]}
                {v !== 'all' && v !== 'counts' && (
                  <span
                    className={`ml-1.5 tabular-nums ${v === view ? 'text-white/80' : 'text-ink-faint'}`}
                  >
                    {size(data, v)}
                  </span>
                )}
              </Link>
            ))}
          </nav>
          <Card title={VIEWS[view]}>
            {view === 'all' && <All data={data} />}
            {view === 'moves' && <Moves data={data} />}
            {view === 'counts' && <Found companyId={company.id} id={data.product.id} />}
            {view === 'putaway' && <Putaways data={data} />}
            {view === 'expiry' && <Expiry data={data} />}
            {view === 'photos' && <Photos data={data} />}
          </Card>
        </>
      )}
    </div>
  );
}

function size(d: ProductData, v: Exclude<View, 'all' | 'counts'>): number {
  return {
    moves: d.moves.length + d.flows.length,
    putaway: d.puts.length,
    expiry: d.expiry.length,
    photos: d.photos.length + d.shelfPhotos.reduce((n, g) => n + g.photos.length, 0),
  }[v];
}

function Head({ data: { product: p, barcodes, image, stands } }: { data: ProductData }) {
  return (
    <section className="flex flex-wrap items-start gap-4 rounded-2xl border border-rule bg-paper-sunk p-4">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
        <img src={image} alt="" className="h-28 w-28 rounded-xl object-cover" />
      ) : (
        <span className="grid h-28 w-28 place-items-center rounded-xl bg-paper text-xs text-ink-faint">
          ფოტო არ არის
        </span>
      )}
      <div className="min-w-0 flex-1 basis-60">
        <h1 className="text-xl font-semibold text-ink">
          {[p.name, p.variant].filter(Boolean).join(' ')}
        </h1>
        <p className="mt-1 text-sm break-words tabular-nums text-ink-soft">
          {[...new Set([p.sku, ...barcodes])].join(' · ')}
        </p>
        {(p.brand || p.supplier) && (
          <p className="text-sm text-ink-soft">
            {[p.brand, p.supplier && `მომწოდებელი: ${p.supplier}`].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>
      {stands.length > 0 && (
        <dl className="grid gap-1 text-sm">
          <dt className="font-semibold text-ink">ნაშთი</dt>
          {stands.map((s, i) => (
            <dd key={i} className="flex justify-between gap-6">
              <span className="text-ink-soft">{s.warehouse}</span>
              <b className="tabular-nums">{q(s.qty)}</b>
            </dd>
          ))}
        </dl>
      )}
    </section>
  );
}

const th = 'border border-rule-strong px-3 py-2 text-left font-semibold';
const td = 'border border-rule px-3 py-2 align-top';
const num = `${td} text-right tabular-nums`;

function Table({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
  if (!rows.length) return <EmptyState title={empty} description="" />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-collapse text-sm">
        <thead className="bg-[var(--grid-head)]">
          <tr>
            {head.map((h) => (
              <th key={h} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={typeof c === 'number' ? num : td}>
                  {typeof c === 'number' ? q(c) : c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const change = (v: number) => (
  <b
    className={`tabular-nums ${v < 0 ? 'text-mismatch' : v > 0 ? 'text-[#2563eb]' : 'text-ink-soft'}`}
  >
    {signed(v)}
  </b>
);

const countKind = (c: ProductData['counts'][number]) =>
  c.second
    ? 'მეორე დათვლა'
    : c.form === 'review'
      ? 'გადამოწმება'
      : c.form === 'missed'
        ? 'გამორჩენილი'
        : 'აღწერა';

/** Everything on one line of time, newest first. */
function All({ data }: { data: ProductData }) {
  const rows = [
    ...data.moves.map((m) => ({
      at: m.at,
      what: 'ნაშთი',
      where: m.warehouse,
      shelf: '',
      qty: m.from === null ? q(m.to) : `${q(m.from)} → ${q(m.to)}`,
    })),
    ...data.flows.map((f) => ({
      at: f.moved_on ?? '',
      what: f.kind === 'receipts' ? 'მიღება' : 'გადატანა',
      where:
        f.kind === 'receipts' ? (f.location ?? '—') : `${f.from_loc ?? '—'} → ${f.to_loc ?? '—'}`,
      shelf: '',
      qty: q(f.qty),
    })),
    ...data.counts.map((c) => ({
      at: c.at,
      what: countKind(c),
      where: c.where,
      shelf: c.shelf ?? '',
      qty: q(c.qty),
    })),
    ...data.puts.map((x) => ({
      at: x.created_at,
      what: 'დადება',
      where: x.site_name,
      shelf: x.shelf,
      qty: q(x.qty),
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <Table
      empty="ამ პროდუქტზე ჩანაწერი ჯერ არ არის"
      head={['როდის', 'რა მოხდა', 'ფილიალი', 'თარო', 'რაოდენობა']}
      rows={rows.slice(0, 300).map((r) => [
        <span key="t" className="whitespace-nowrap tabular-nums">
          {at(r.at)}
        </span>,
        r.what,
        r.where,
        r.shelf,
        <b key="q" className="whitespace-nowrap tabular-nums">
          {r.qty}
        </b>,
      ])}
    />
  );
}

function Moves({ data }: { data: ProductData }) {
  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <p className="text-sm text-ink-soft">
          როგორ იცვლებოდა ნაშთი ატვირთულ ფაილებში. გაყიდვა და მიღება ცალ-ცალკე აქ არ ჩანს, მხოლოდ
          მათი ჯამური ცვლილება.
        </p>
        <Table
          empty="ნაშთის ცვლილება არ არის"
          head={['როდის', 'ფილიალი', 'იყო', 'გახდა', 'ცვლილება']}
          rows={data.moves.map((m) => [
            time(m.at),
            m.warehouse,
            m.from ?? '—',
            m.to,
            m.from === null ? 'პირველი ნაშთი' : change(Math.round((m.to - m.from) * 1000) / 1000),
          ])}
        />
      </div>
      {data.flows.length > 0 && (
        <div className="grid gap-2">
          <h3 className="font-semibold">მიღება და გადატანა (ყოველდღიური ფაილები)</h3>
          <Table
            empty=""
            head={['თარიღი', 'რა', 'საიდან', 'სად', 'რაოდენობა']}
            rows={data.flows.map((f) => [
              at(f.moved_on ?? ''),
              f.kind === 'receipts' ? 'მიღება' : 'გადატანა',
              f.from_loc ?? '',
              f.kind === 'receipts' ? (f.location ?? '') : (f.to_loc ?? ''),
              Number(f.qty),
            ])}
          />
        </div>
      )}
    </div>
  );
}

function Putaways({ data }: { data: ProductData }) {
  return (
    <Table
      empty="თაროზე დადება ჯერ არ ჩაწერილა"
      head={['როდის', 'ფილიალი', 'თარო', 'რაოდენობა', 'ვადა', 'შენიშვნა']}
      rows={data.puts.map((x) => [
        time(x.created_at),
        x.site_name,
        x.shelf,
        Number(x.qty),
        x.expiry ? ddmmyyyy(x.expiry) : '',
        x.note ?? '',
      ])}
    />
  );
}

const FROM = { book: 'ნაშთი', count: 'აღწერა', putaway: 'დადება', receipt: 'მიღება' } as const;

function Expiry({ data }: { data: ProductData }) {
  return (
    <Table
      empty="ვადა ჯერ არსად ჩაწერილა"
      head={['ვადა', 'დარჩა', 'ფილიალი', 'თარო', 'რაოდენობა', 'წყარო']}
      rows={data.expiry.map((e) => [
        <b key="e" className="tabular-nums">
          {ddmmyyyy(e.expiry)}
        </b>,
        <span
          key="d"
          className={
            e.days < 0 ? 'font-semibold text-mismatch' : e.days <= 30 ? 'text-review' : undefined
          }
        >
          {e.days < 0
            ? `გასულია ${-e.days} დღის წინ`
            : e.days === 0
              ? 'დღეს გადის'
              : `${e.days} დღე`}
        </span>,
        e.where,
        e.shelf ?? '',
        e.qty,
        `${FROM[e.from]}, ${at(e.at)}`,
      ])}
    />
  );
}

function Photos({ data }: { data: ProductData }) {
  if (!data.photos.length && !data.shelfPhotos.length)
    return <EmptyState title="ფოტო ჯერ არ არის" description="" />;
  const items = (l: ProductData['photos']) =>
    l.map((x) => ({
      id: x.id,
      kind: 'photo' as const,
      url: x.url,
      caption: `${x.caption} · ${time(x.at)}`,
    }));
  return (
    <div className="grid gap-5">
      {data.photos.length > 0 && (
        <div className="grid gap-2">
          <h3 className="font-semibold">პროდუქტის ფოტოები ({data.photos.length})</h3>
          <MediaGallery items={items(data.photos)} />
        </div>
      )}
      {data.shelfPhotos.length > 0 && (
        <div className="grid gap-4">
          <h3 className="font-semibold">თაროს საერთო ფოტოები</h3>
          {data.shelfPhotos.map((g) => (
            <section key={g.place} className="grid gap-2 border-t border-rule pt-3">
              <h4 className="text-sm font-semibold text-ink-soft">{g.place}</h4>
              {g.photos.length > 0 && <MediaGallery items={items(g.photos)} />}
              {g.other.length > 0 && (
                <details>
                  <summary className="cursor-pointer py-1 text-sm text-ink-soft">
                    ამ თაროს სხვა ფოტოები ({g.other.length}). გადაღებულია ამ პროდუქტის დათვლამდე და,
                    სავარაუდოდ, ის არ ჩანს
                  </summary>
                  <div className="mt-2">
                    <MediaGallery items={items(g.other)} />
                  </div>
                </details>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
