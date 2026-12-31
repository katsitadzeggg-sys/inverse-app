import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { readAll } from '@/lib/read-all';
import { bookMoves, byExpiry, mayShow, type Batch, type BookState } from '@/lib/product-moves';

type Entry = {
  id: string;
  stocktake_id: string;
  location_id: string | null;
  quantity: number;
  expiry_date: string | null;
  photo_path: string | null;
  more_photos?: string[] | null;
  created_at: string;
  locations: { code: string } | null;
};
type Stocktake = {
  id: string;
  number: string;
  branch: string | null;
  client_name: string | null;
  name: string;
  form_kind: string | null;
  archived_at: string | null;
};
type Put = {
  id: string;
  site_name: string;
  shelf: string;
  qty: number;
  expiry: string | null;
  photo_path: string | null;
  note: string | null;
  created_at: string;
};
type Flow = {
  id: string;
  kind: 'receipts' | 'transfers';
  location: string | null;
  from_loc: string | null;
  to_loc: string | null;
  qty: number;
  expiry: string | null;
  moved_on: string | null;
};
export type Photo = { id: string; url: string; caption: string; at: string };
/** Photos of one shelf of one branch; `other`: likely of another part of it. */
export type ShelfPhotos = { place: string; photos: Photo[]; other: Photo[] };

const SHELF_PHOTOS = 24;

/**
 * Everything the app knows about one product. Read with the caller's rights:
 * row-level security, and the company on every query besides.
 */
export async function loadProduct(companyId: string, id: string) {
  const supabase = await createClient();
  const { data: p } = await supabase
    .from('products')
    .select('id, name, variant, brand, sku, barcode, unit, supplier, image_url')
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle<{
      id: string;
      name: string;
      variant: string | null;
      brand: string | null;
      sku: string;
      barcode: string | null;
      unit: string | null;
      supplier: string | null;
      image_url: string | null;
    }>();
  if (!p) return null;

  const entries = (table: 'stocktake_entries' | 'stocktake_second_entries') =>
    readAll<Entry>((a, b) =>
      supabase
        .from(table)
        .select(
          `id, stocktake_id, location_id, quantity, expiry_date, photo_path, ${table === 'stocktake_entries' ? 'more_photos, ' : ''}created_at, locations (code)`,
        )
        .eq('company_id', companyId)
        .eq('product_id', id)
        .order('id')
        .range(a, b)
        .returns<Entry[]>(),
    );
  const [first, second, stocktakes, book, log, versions, puts, codes] = await Promise.all([
    entries('stocktake_entries'),
    entries('stocktake_second_entries'),
    readAll<Stocktake>((a, b) =>
      supabase
        .from('stocktakes')
        .select('id, number, branch, client_name, name, form_kind, archived_at')
        .eq('company_id', companyId)
        .order('id')
        .range(a, b),
    ),
    readAll<{
      stocktake_id: string;
      book_qty: number;
      expiry_date: string | null;
      created_at: string;
      locations: { code: string } | null;
    }>((a, b) =>
      supabase
        .from('stocktake_book')
        .select('stocktake_id, book_qty, expiry_date, created_at, locations (code)')
        .eq('company_id', companyId)
        .eq('product_id', id)
        .order('id')
        .range(a, b)
        .returns<never[]>(),
    ),
    readAll<{ version_id: string | null; qty: number }>((a, b) =>
      supabase
        .from('stocktake_book_log')
        .select('version_id, qty')
        .eq('company_id', companyId)
        .eq('product_id', id)
        .order('id')
        .range(a, b),
    ),
    readAll<{ id: string; stocktake_id: string; loaded_at: string; status: string }>((a, b) =>
      supabase
        .from('stocktake_book_versions')
        .select('id, stocktake_id, loaded_at, status')
        .eq('company_id', companyId)
        .in('status', ['active', 'replaced'])
        .order('id')
        .range(a, b),
    ),
    readAll<Put>((a, b) =>
      supabase
        .from('putaways')
        .select('id, site_name, shelf, qty, expiry, photo_path, note, created_at')
        .eq('company_id', companyId)
        .eq('product_id', id)
        .is('voided_at', null)
        .order('id')
        .range(a, b),
    ),
    supabase
      .from('product_barcodes')
      .select('barcode')
      .eq('company_id', companyId)
      .eq('product_id', id)
      .then(({ data }) => (data ?? []).map((r) => r.barcode as string)),
  ]);
  const barcodes = [...new Set([p.barcode, p.sku, ...codes].filter((c): c is string => !!c))];
  const { data: flowRows, error: flowError } = await supabase
    .from('expiry_movements')
    .select('id, kind, location, from_loc, to_loc, qty, expiry, moved_on')
    .eq('company_id', companyId)
    .in('barcode', barcodes)
    .order('moved_on', { ascending: false, nullsFirst: false })
    .limit(500)
    .returns<Flow[]>();
  if (flowError) throw new Error(flowError.message);
  const flows = flowRows ?? [];

  const byId = new Map(stocktakes.map((s) => [s.id, s]));
  const place = (stocktake: string) => {
    const s = byId.get(stocktake);
    return s ? s.branch || s.client_name || s.name : '—';
  };

  // The balance over time: every file that was in force, and the product in it.
  // A form's balance is frozen when it is made, so only the counts themselves.
  const inVersion = new Map<string, number>();
  for (const l of log)
    if (l.version_id)
      inVersion.set(l.version_id, (inVersion.get(l.version_id) ?? 0) + Number(l.qty));
  const now = new Map<string, number>();
  for (const b of book)
    now.set(b.stocktake_id, (now.get(b.stocktake_id) ?? 0) + Number(b.book_qty));
  const known = new Set(versions.filter((v) => inVersion.has(v.id)).map((v) => v.stocktake_id));
  for (const s of now.keys()) known.add(s);
  const states: BookState[] = versions
    .filter((v) => known.has(v.stocktake_id) && byId.get(v.stocktake_id)?.form_kind === null)
    .map((v) => ({
      stocktake: v.stocktake_id,
      warehouse: place(v.stocktake_id),
      at: v.loaded_at,
      qty: v.status === 'active' ? (now.get(v.stocktake_id) ?? 0) : (inVersion.get(v.id) ?? 0),
    }));
  const moves = bookMoves(states);

  const batches: Batch[] = [
    ...book
      .filter((b) => b.expiry_date && !byId.get(b.stocktake_id)?.form_kind)
      .map((b) => ({
        expiry: b.expiry_date!,
        where: place(b.stocktake_id),
        shelf: b.locations?.code ?? null,
        qty: Number(b.book_qty),
        from: 'book' as const,
        at: b.created_at,
      })),
    ...first
      .filter((e) => e.expiry_date)
      .map((e) => ({
        expiry: e.expiry_date!,
        where: place(e.stocktake_id),
        shelf: e.locations?.code ?? null,
        qty: Number(e.quantity),
        from: 'count' as const,
        at: e.created_at,
      })),
    ...puts
      .filter((x) => x.expiry)
      .map((x) => ({
        expiry: x.expiry!,
        where: x.site_name,
        shelf: x.shelf,
        qty: Number(x.qty),
        from: 'putaway' as const,
        at: x.created_at,
      })),
    ...flows
      .filter((f) => f.kind === 'receipts' && f.expiry)
      .map((f) => ({
        expiry: f.expiry!,
        where: f.location ?? '—',
        shelf: null,
        qty: Number(f.qty),
        from: 'receipt' as const,
        at: f.moved_on ?? '',
      })),
  ];
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tbilisi' });

  // Photos of the product itself, then of the shelves it was counted on.
  const own: { path: string; caption: string; at: string }[] = [];
  for (const e of [...first, ...second])
    for (const path of [e.photo_path, ...(e.more_photos ?? [])])
      if (path)
        own.push({
          path,
          caption: [place(e.stocktake_id), e.locations?.code].filter(Boolean).join(' · '),
          at: e.created_at,
        });
  for (const x of puts)
    if (x.photo_path)
      own.push({
        path: x.photo_path,
        caption: `${x.site_name} · ${x.shelf} · დადება`,
        at: x.created_at,
      });
  own.sort((a, b) => b.at.localeCompare(a.at));

  const spots = new Set(first.map((e) => `${e.stocktake_id}|${e.location_id}`));
  const shelfIds = [...new Set(first.map((e) => e.location_id).filter((l): l is string => !!l))];
  const { data: media } = shelfIds.length
    ? await supabase
        .from('stocktake_media')
        .select('path, stocktake_id, location_id, created_at, locations (code)')
        .eq('company_id', companyId)
        .eq('kind', 'photo')
        .in('stocktake_id', [...new Set(first.map((e) => e.stocktake_id))].slice(0, 60))
        .in('location_id', shelfIds.slice(0, 60))
        .order('created_at', { ascending: false })
        .limit(300)
        .returns<
          {
            path: string;
            stocktake_id: string;
            location_id: string;
            created_at: string;
            locations: { code: string } | null;
          }[]
        >()
    : { data: [] };
  const shot = (media ?? [])
    .filter((m) => spots.has(`${m.stocktake_id}|${m.location_id}`))
    .slice(0, SHELF_PHOTOS);
  // When the counting of each photographed shelf began, whatever the product.
  const lines = shot.length
    ? await readAll<{ stocktake_id: string; location_id: string; created_at: string }>((a, b) =>
        supabase
          .from('stocktake_entries')
          .select('stocktake_id, location_id, created_at')
          .eq('company_id', companyId)
          .in('stocktake_id', [...new Set(shot.map((m) => m.stocktake_id))])
          .in('location_id', [...new Set(shot.map((m) => m.location_id))])
          .order('id')
          .range(a, b),
      )
    : [];
  const began = new Map<string, string>();
  for (const l of lines) {
    const key = `${l.stocktake_id}|${l.location_id}`;
    const had = began.get(key);
    if (!had || l.created_at < had) began.set(key, l.created_at);
  }
  const shelves = shot.map((m) => {
    const key = `${m.stocktake_id}|${m.location_id}`;
    const counted = first
      .filter((e) => `${e.stocktake_id}|${e.location_id}` === key)
      .map((e) => e.created_at);
    return {
      path: m.path,
      caption: [place(m.stocktake_id), m.locations?.code].filter(Boolean).join(' · '),
      at: m.created_at,
      shows: mayShow(m.created_at, counted, began.get(key) ?? m.created_at),
    };
  });

  const mine = (path: string) => path.startsWith(`${companyId}/`);
  const cover = p.image_url && !/^https?:/.test(p.image_url) ? p.image_url : null;
  const paths = [
    ...new Set([...own, ...shelves].map((x) => x.path).concat(cover ? [cover] : [])),
  ].filter(mine);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabase.storage
      .from('stocktake-media')
      .createSignedUrls(paths.slice(0, 200), 60 * 60);
    for (const u of data ?? []) if (u.path && u.signedUrl) urls.set(u.path, u.signedUrl);
  }
  const shown = (list: typeof own): Photo[] => {
    const seen = new Set<string>();
    return list.flatMap((x) => {
      const url = urls.get(x.path);
      if (!url || seen.has(x.path)) return [];
      seen.add(x.path);
      return [{ id: x.path, url, caption: x.caption, at: x.at }];
    });
  };
  const photos = shown(own);
  const shelfPhotos: ShelfPhotos[] = [...new Set(shelves.map((x) => x.caption))]
    .map((name) => {
      const here = shelves.filter((x) => x.caption === name);
      return {
        place: name,
        photos: shown(here.filter((x) => x.shows)),
        other: shown(here.filter((x) => !x.shows)),
      };
    })
    .filter((g) => g.photos.length + g.other.length > 0)
    .sort((a, b) => a.place.localeCompare(b.place, 'ka'));
  return {
    product: p,
    barcodes: barcodes.filter((c) => c !== p.sku || c === p.barcode),
    image:
      (p.image_url && /^https?:/.test(p.image_url) ? p.image_url : cover && urls.get(cover)) ||
      photos[0]?.url ||
      null,
    counts: [
      ...first.map((e) => ({ ...e, second: false })),
      ...second.map((e) => ({ ...e, second: true })),
    ]
      .map((e) => ({
        id: e.id,
        at: e.created_at,
        where: place(e.stocktake_id),
        form: byId.get(e.stocktake_id)?.form_kind ?? null,
        second: e.second,
        shelf: e.locations?.code ?? null,
        qty: Number(e.quantity),
      }))
      .sort((a, b) => b.at.localeCompare(a.at)),
    /** Where it stands in a balance now (the archive left out). */
    stands: [...now]
      .filter(([s, q]) => q && byId.get(s) && !byId.get(s)!.archived_at && !byId.get(s)!.form_kind)
      .map(([s, qty]) => ({ warehouse: place(s), qty: Math.round(qty * 1000) / 1000 }))
      .sort((a, b) => a.warehouse.localeCompare(b.warehouse, 'ka')),
    moves,
    flows,
    puts: puts.sort((a, b) => b.created_at.localeCompare(a.created_at)),
    expiry: byExpiry(batches, today),
    photos,
    shelfPhotos,
  };
}
export type ProductData = NonNullable<Awaited<ReturnType<typeof loadProduct>>>;
