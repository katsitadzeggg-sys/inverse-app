'use server';

import { todayTbilisi } from '@/lib/property';
import { shelfName } from '@/lib/shelf-name';
import { revalidatePath } from 'next/cache';
import { redirect, RedirectType } from 'next/navigation';
import { closeFirst, LOCKED_NOTE, stageState, stocktakeFamily } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';
import { isTemporary, isUuid } from '@/lib/outbox-rules';
import { requireSession } from '@/lib/session';
import { codeFilters } from '@/lib/code-filters';
import { lineExtras } from '@/lib/line-photos';
import { barcodeVariants, fixDashes, mkhedruli, upperLatin } from '@/lib/text';
import type { Product } from '@/types/database';

export type FormState = {
  error?: string;
  notice?: string;
  /** The open shelf that stands in the way: where to go to close it. */
  open?: { href: string; code: string };
};

const isManager = (role: string) => role === 'owner' || role === 'admin';

/**
 * A counter has one shelf open at a time. The one in the way is looked up by
 * the counter of the shelf being opened, not by who is signed in: a manager
 * reopening someone's shelf was told to close one that was never named (26.12).
 */
async function openShelfInWay(
  supabase: Awaited<ReturnType<typeof createClient>>,
  stocktakeId: string,
  counterId: string | null,
): Promise<FormState> {
  const { data } = await supabase
    .from('stocktake_zones')
    .select('location_id, locations (code), user_profiles (full_name, email)')
    .eq('stocktake_id', stocktakeId)
    .eq('counter_id', counterId ?? '')
    .eq('status', 'counting')
    .maybeSingle<{
      location_id: string;
      locations: { code: string } | null;
      user_profiles: { full_name: string | null; email: string } | null;
    }>();
  const code = data?.locations?.code;
  if (!data || !code) return { error: 'ჯერ დახურე ღია თარო — ერთდროულად ერთი თარო.' };
  const who = data.user_profiles?.full_name ?? data.user_profiles?.email;
  return {
    error: `ჯერ დახურე ღია თარო ${code}${who ? ` (${who})` : ''} — ერთ მთვლელს ერთდროულად ერთი თარო აქვს ღია.`,
    open: { href: `/count/${stocktakeId}/${data.location_id}`, code },
  };
}

/** Owners/admins open a new stocktake; the database gives it its number. */
export async function createStocktake(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireSession();
  const manager = isManager(session.profile.role);
  const requested = String(formData.get('kind') ?? 'stock');
  // A counter may open one only with the permission, and only in their modules.
  if (
    !manager &&
    !(session.profile.can_open && (session.profile.modules ?? []).includes(requested as never))
  ) {
    return { error: 'ინვენტარიზაციის გახსნის უფლება არ გაქვს. მიმართე მენეჯერს.' };
  }
  const client =
    (manager ? String(formData.get('client_name') ?? '').trim() : '') || session.company.name;
  const branch = String(formData.get('branch') ?? '').trim();
  const date = String(formData.get('count_date') ?? '').trim();
  const address = String(formData.get('address') ?? '')
    .trim()
    .slice(0, 300);
  const lat = Number(formData.get('lat'));
  const lng = Number(formData.get('lng'));
  const point =
    formData.get('lat') && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : {};
  const kindRaw = String(formData.get('kind') ?? 'stock');
  const kind = kindRaw === 'expiry' || kindRaw === 'assets' ? kindRaw : 'stock';
  if (!client) return { error: 'ჩაწერე კომპანია.' };
  if (!branch) return { error: 'ჩაწერე საწყობი ან ფილიალი.' };

  const supabase = await createClient();
  // One open stocktake per warehouse and kind (Giorgi, 27.11): a second one has
  // no use — two counters work in the same one, each on their own shelf. The
  // missed / re-check forms and an expiry check are separate and still open.
  const { data: already } = await supabase
    .from('stocktakes')
    .select('id')
    .eq('company_id', session.company.id)
    .eq('status', 'open')
    .eq('kind', kind)
    .is('archived_at', null)
    .is('form_kind', null)
    .ilike('branch', branch.replace(/[%_\\]/g, '\\$&'))
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string }>();
  if (already) redirect(manager ? `/manage/${already.id}` : `/count/${already.id}`);
  // The manager names the warehouse's new cycle when none is open there
  // (otherwise the stocktake joins the open one).
  let cycleId: string | undefined;
  const cycleName = String(formData.get('cycle_name') ?? '').trim();
  if (manager && kind !== 'assets' && cycleName) {
    const { data: made, error: cErr } = await supabase.rpc('create_count_cycle', {
      p_warehouse: branch,
      p_name: cycleName,
    });
    if (cErr && !/open cycle exists/.test(cErr.message))
      return { error: `ციკლი ვერ შეიქმნა: ${cErr.message.slice(0, 150)}` };
    if (made) cycleId = made as string;
  }
  const { data, error } = await supabase
    .from('stocktakes')
    .insert({
      company_id: session.company.id,
      ...(cycleId ? { cycle_id: cycleId } : {}),
      name: `${client} · ${branch}`,
      client_name: client,
      branch,
      kind,
      address: address || null,
      ...point,
      // Counters always open for today (Tbilisi: the database's own day is UTC,
      // yesterday until 04:00); managers may set the date.
      count_date: manager && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayTbilisi(),
      created_by: session.userId,
    })
    .select('id')
    .single();
  if (error) return { error: error.message };
  // Fixed assets: start from this object's last register.
  if (kind === 'assets') await supabase.rpc('copy_asset_register', { p_stocktake: data.id });
  else await supabase.rpc('copy_stock_book', { p_stocktake: data.id }); // stock / expiry: the object's last book
  // Counter's fixed assets: the first room is typed on the same form — straight into it.
  const room = String(formData.get('room') ?? '').trim();
  if (!manager && kind === 'assets' && room) {
    const fd = new FormData();
    fd.set('code', room);
    fd.set('create', '1');
    fd.set('name', room);
    if ('lat' in point) {
      fd.set('lat', String(point.lat));
      fd.set('lng', String(point.lng));
    }
    await openZone(data.id, {}, fd); // redirects into the room
  }
  redirect(manager ? `/manage/${data.id}` : `/count/${data.id}`);
}

/** T-01, t1, "T 1" and T-001 are the same shelf. */
function normCode(code: string): string {
  // Latin letters to upper case only: toUpperCase() would turn Georgian into
  // Mtavruli and the regex below would then drop every Georgian letter.
  return upperLatin(mkhedruli(code))
    .replace(/[^A-Z0-9\u10D0-\u10FF]+/g, '')
    .replace(/(^|[^0-9])0+(?=[0-9])/g, '$1');
}

type Loc = { id: string; code: string; name: string };

async function findShelf(companyId: string, text: string): Promise<Loc | null> {
  const supabase = await createClient();
  const { data: exact } = await supabase
    .from('locations')
    .select('id, code, name')
    .eq('company_id', companyId)
    .ilike('code', text.replace(/[%_]/g, ''))
    .maybeSingle<Loc>();
  if (exact) return exact;
  const want = normCode(text);
  if (!want) return null;
  const { data } = await supabase
    .from('locations')
    .select('id, code, name')
    .eq('company_id', companyId)
    .limit(5000);
  return ((data ?? []) as Loc[]).find((l) => normCode(l.code) === want) ?? null;
}

/**
 * Text read off a shelf label by the camera (or typed) → the shelf it names,
 * for the counter to confirm. Tries each word of the reading.
 */
export async function matchShelf(text: string): Promise<Loc | null> {
  const session = await requireSession();
  text = fixDashes(text);
  const words = [text, ...text.split(/\s+/)].map((w) => w.trim()).filter((w) => w.length >= 2);
  for (const w of words) {
    const hit = await findShelf(session.company.id, w);
    if (hit) return hit;
  }
  return null;
}

/**
 * The counter scans, reads or types a shelf code. One shelf at a time: while
 * they have an open shelf in this stocktake, another is refused. A shelf that
 * is not in the system can be created on the spot (unnumbered warehouses).
 */
/**
 * Second count (0073): this person counts a shelf someone else already has
 * in this stocktake. Their lines go to stocktake_second_entries, blind to the
 * first count; nothing that sums stocktake_entries sees them. False before
 * the migration (no table).
 */
async function secondOpen(
  supabase: Awaited<ReturnType<typeof createClient>>,
  stocktakeId: string,
  locationId: string,
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('stocktake_second_zones')
    .select('id')
    .eq('stocktake_id', stocktakeId)
    .eq('location_id', locationId)
    .eq('counter_id', userId)
    .eq('status', 'counting')
    .limit(1);
  return !error && !!data?.length;
}

/** Close my second count of a shelf; the lists compare it with the first. */
export async function finishSecondZone(stocktakeId: string, locationId: string): Promise<void> {
  const session = await requireSession();
  const supabase = await createClient();
  await supabase
    .from('stocktake_second_zones')
    .update({ status: 'done', done_at: new Date().toISOString() })
    .eq('stocktake_id', stocktakeId)
    .eq('location_id', locationId)
    .eq('counter_id', session.userId);
  revalidatePath(`/count/${stocktakeId}`);
  redirect(`/count/${stocktakeId}`);
}

export async function openZone(
  stocktakeId: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requireSession();
  if (!session.canWrite) return { error: 'შენს როლს დათვლა არ შეუძლია.' };
  {
    const supabase = await createClient();
    const { data: allowed } = await supabase.rpc('can_count_in', { p_stocktake: stocktakeId });
    if (allowed === false)
      return { error: 'ამ ინვენტარიზაციაზე არ ხარ დანიშნული. მიმართე მენეჯერს.' };
  }
  if ((await stageState(await createClient(), stocktakeId)).locked) return { error: LOCKED_NOTE };
  const code = fixDashes(String(formData.get('code') ?? '').trim());
  if (/^(https?:\/\/|www\.)/i.test(code))
    return { error: 'ეს ვებ-ლინკის QR-ია, თაროს კოდი არ არის. დაასკანერე თაროს ეტიკეტი.' };
  const create = formData.get('create') === '1';
  // Where the phone was when the shelf was opened (if the person allowed it).
  const gLat = Number(formData.get('lat'));
  const gLng = Number(formData.get('lng'));
  const gAcc = Number(formData.get('acc'));
  const position =
    formData.get('lat') && Number.isFinite(gLat) && Number.isFinite(gLng)
      ? {
          lat: gLat,
          lng: gLng,
          accuracy_m: Number.isFinite(gAcc) ? gAcc : null,
          located_at: new Date().toISOString(),
        }
      : {};
  const description = String(formData.get('name') ?? '').trim();
  if (!code && !create) return { error: 'დაასკანერე ან ჩაწერე თაროს კოდი.' };

  const supabase = await createClient();

  // One shelf at a time.
  const { data: open } = await supabase
    .from('stocktake_zones')
    .select('location_id, locations (code)')
    .eq('stocktake_id', stocktakeId)
    .eq('counter_id', session.userId)
    .eq('status', 'counting')
    .maybeSingle<{ location_id: string; locations: { code: string } | null }>();

  let location = code ? await findShelf(session.company.id, code) : null;

  // "Next room" on the room page: the room being left is closed on the way.
  // Fixed assets: opening another room closes the one left open.
  const { data: stKind } = await supabase
    .from('stocktakes')
    .select('kind')
    .eq('id', stocktakeId)
    .maybeSingle<{ kind: string }>();
  const closing =
    String(formData.get('close') ?? '') ||
    (stKind?.kind === 'assets' && open ? open.location_id : '');
  if (open && closing && open.location_id === closing && open.location_id !== location?.id) {
    const { error } = await supabase.rpc('finish_stocktake_zone', {
      p_stocktake: stocktakeId,
      p_location: closing,
    });
    if (error) return { error: error.message };
  } else if (open && open.location_id !== location?.id) {
    return {
      error: `ჯერ დახურე ${open.locations?.code ?? ''}, მერე გახსენი ახალი.`,
      open: {
        href: `/count/${stocktakeId}/${open.location_id}`,
        code: open.locations?.code ?? '',
      },
    };
  }

  // Stock: a closed shelf needs its photo before the next one opens
  // (Giorgi, 07.12). Reopening that same shelf stays possible.
  if (stKind?.kind !== 'assets') {
    const { data: doneZones } = await supabase
      .from('stocktake_zones')
      .select('location_id, locations (code)')
      .eq('stocktake_id', stocktakeId)
      .eq('counter_id', session.userId)
      .eq('status', 'done')
      .returns<{ location_id: string; locations: { code: string } | null }[]>();
    const others = (doneZones ?? []).filter((z) => z.location_id !== location?.id);
    if (others.length) {
      const { data: shot } = await supabase
        .from('stocktake_media')
        .select('location_id')
        .eq('stocktake_id', stocktakeId)
        .in(
          'location_id',
          others.map((z) => z.location_id),
        );
      const has = new Set((shot ?? []).map((m) => m.location_id as string));
      const missing = others.filter((z) => !has.has(z.location_id));
      if (missing.length)
        return {
          error: `ჯერ გადაიღე ${missing
            .map((z) => z.locations?.code ?? '')
            .join(
              ', ',
            )} — თაროს ფოტოს გარეშე შემდეგ თაროზე ვერ გადახვალ. „ჩემი თაროები“ → თარო → 📷.`,
        };
    }
  }

  if (!location) {
    if (!create) return { error: `თარო „${code}“ სისტემაში არ არის.`, notice: 'missing' };
    let newCode = code;
    if (!newCode) {
      const { data: zs } = await supabase
        .from('locations')
        .select('code')
        .eq('company_id', session.company.id)
        .like('code', 'Z-%');
      const max = Math.max(
        0,
        ...((zs ?? []) as { code: string }[]).map((z) => Number(z.code.slice(2)) || 0),
      );
      newCode = `Z-${String(max + 1).padStart(3, '0')}`;
    }
    const { data: made, error } = await supabase
      .from('locations')
      .insert({
        company_id: session.company.id,
        code: newCode,
        name: description || newCode,
        kind: 'shelf',
      })
      .select('id, code, name')
      .single<Loc>();
    if (error) return { error: error.message };
    location = made;
  }

  const { data: zone } = await supabase
    .from('stocktake_zones')
    .select('id, counter_id, status')
    .eq('stocktake_id', stocktakeId)
    .eq('location_id', location.id)
    .maybeSingle<{ id: string; counter_id: string | null; status: string }>();

  if (zone) {
    if (zone.counter_id !== session.userId && !isManager(session.profile.role)) {
      // Asked for a second count of this shelf: my own session, blind.
      if (formData.get('second') === '1') {
        const { data: mine } = await supabase
          .from('stocktake_second_zones')
          .select('id')
          .eq('stocktake_id', stocktakeId)
          .eq('location_id', location.id)
          .eq('counter_id', session.userId)
          .maybeSingle<{ id: string }>();
        const { error: sErr } = mine
          ? await supabase
              .from('stocktake_second_zones')
              .update({ status: 'counting', done_at: null })
              .eq('id', mine.id)
          : await supabase.from('stocktake_second_zones').insert({
              company_id: session.company.id,
              stocktake_id: stocktakeId,
              location_id: location.id,
              counter_id: session.userId,
            });
        if (sErr) return { error: sErr.message };
        redirect(`/count/${stocktakeId}/${location.id}`);
      }
      const { data: who } = await supabase
        .from('user_profiles')
        .select('full_name, email')
        .eq('id', zone.counter_id ?? '')
        .maybeSingle<{ full_name: string | null; email: string }>();
      return {
        error: `${location.code}-ს ითვლის ${who?.full_name ?? who?.email ?? 'სხვა თანამშრომელი'}.`,
        notice: `second:${location.code}`,
      };
    }
    if (zone.status === 'done') {
      // The shelf's own counter may reopen it (a wrong count, a product left
      // out); someone else's closed shelf only a manager reopens.
      if (zone.counter_id !== session.userId && !isManager(session.profile.role))
        return {
          error: `${location.code} უკვე დახურულია. ხელახლა გახსნა მხოლოდ მენეჯერს შეუძლია.`,
        };
      const { error: reErr } = await supabase
        .from('stocktake_zones')
        .update({ status: 'counting', done_at: null, ...position })
        .eq('id', zone.id);
      // One shelf at a time per person: another of theirs is still open.
      if (reErr)
        return reErr.code === '23505'
          ? openShelfInWay(supabase, stocktakeId, zone.counter_id)
          : { error: reErr.message };
    } else if ('lat' in position) {
      await supabase.from('stocktake_zones').update(position).eq('id', zone.id);
    }
  } else {
    const { error } = await supabase.from('stocktake_zones').insert({
      company_id: session.company.id,
      stocktake_id: stocktakeId,
      location_id: location.id,
      counter_id: session.userId,
      ...position,
    });
    if (error) {
      return {
        error:
          error.code === '23505'
            ? 'ჯერ დახურე შენი ღია თარო / ოთახი, ან ამას სხვა ითვლის.'
            : error.message,
      };
    }
  }
  redirect(`/count/${stocktakeId}/${location.id}`);
}

/** Close the shelf now: unresolved items freeze and go to the recheck list. */
export async function finishZone(stocktakeId: string, locationId: string): Promise<void> {
  await requireSession();
  const supabase = await createClient();
  const { error } = await supabase.rpc('finish_stocktake_zone', {
    p_stocktake: stocktakeId,
    p_location: locationId,
  });
  if (error) throw new Error(error.message);
  revalidatePath(`/count/${stocktakeId}`);
  redirect(`/count/${stocktakeId}/${locationId}/done`, RedirectType.replace);
}

/** Fixed assets: close the room and stay on the stocktake page to open the next one. */
export async function finishRoom(stocktakeId: string, locationId: string): Promise<void> {
  await requireSession();
  const supabase = await createClient();
  const { error } = await supabase.rpc('finish_stocktake_zone', {
    p_stocktake: stocktakeId,
    p_location: locationId,
  });
  if (error) throw new Error(error.message);
  revalidatePath(`/count/${stocktakeId}`);
  redirect(`/count/${stocktakeId}`);
}

/** A note for the whole shelf (damage, mixed goods, no label …). */
export async function saveZoneNote(
  stocktakeId: string,
  locationId: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireSession();
  const note = String(formData.get('note') ?? '')
    .trim()
    .slice(0, 2000);
  const supabase = await createClient();
  const { error } = await supabase
    .from('stocktake_zones')
    .update({ note: note || null })
    .eq('stocktake_id', stocktakeId)
    .eq('location_id', locationId);
  if (error) return { error: error.message };
  revalidatePath(`/count/${stocktakeId}`);
  // The summary page saves the note and then leaves: back to the stocktake or straight to the next shelf.
  const next = String(formData.get('next') ?? '');
  if (next === 'close') redirect(`/count/${stocktakeId}`);
  if (next === 'new') redirect(`/count/${stocktakeId}#shelf`);
  return { notice: 'შენახულია' };
}

export type ProductHit = Pick<Product, 'id' | 'sku' | 'barcode' | 'name' | 'variant' | 'unit'> & {
  /** The product's other barcodes (another supplier's, an old one). */
  codes?: string[];
  /** Its name in the accounting program, when it differs (searched too). */
  alt_name?: string | null;
};

/** Products a scanned code belongs to as one of their other barcodes. */
async function altBarcodeProducts(
  supabase: Awaited<ReturnType<typeof createClient>>,
  companyId: string,
  code: string,
): Promise<string[]> {
  const { data } = await supabase
    .from('product_barcodes')
    .select('product_id')
    .eq('company_id', companyId)
    .in('barcode', barcodeVariants(code.replace(/[,()%]/g, '')))
    .limit(5);
  return (data ?? []).map((r) => r.product_id as string);
}

/** Words of a name search, each cut to its stem (case endings dropped). */
function nameStems(q: string): string[] {
  return q
    .replace(/[%_\\"'«»„“”()/.,–—-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length >= 5 ? w.slice(0, -2) : w.length === 4 ? w.slice(0, -1) : w))
    .slice(0, 6);
}

/**
 * Exact barcode or SKU first; then part of a barcode; otherwise a name search.
 * Part of a barcode (Giorgi, 03.12): a code the camera cannot read (worn, on
 * clear glass) can be typed in part — 4 to 12 digits from its end or middle —
 * and the products whose codes hold those digits come up to pick from,
 * those whose code ends in them first.
 */
export async function findProducts(
  query: string,
  { partial = true }: { partial?: boolean } = {},
): Promise<ProductHit[]> {
  const session = await requireSession();
  const q = query.trim();
  if (!q) return [];
  const supabase = await createClient();
  const cols = 'id, sku, barcode, name, variant, unit';
  const { data: exact } = await supabase
    .from('products')
    .select(cols)
    .eq('company_id', session.company.id)
    .eq('active', true)
    .or(
      barcodeVariants(q.replace(/[,()%]/g, ''))
        .flatMap(codeFilters)
        .join(','),
    )
    .limit(5);
  if (exact && exact.length) return exact as ProductHit[];
  const alt = await altBarcodeProducts(supabase, session.company.id, q);
  if (alt.length) {
    const { data } = await supabase.from('products').select(cols).in('id', alt).eq('active', true);
    if (data?.length) return (data as ProductHit[]).map((p) => ({ ...p, codes: [q] }));
  }
  const digits = q.replace(/\s+/g, '');
  if (partial && /^\d{4,12}$/.test(digits)) {
    const [{ data: main }, { data: other }] = await Promise.all([
      supabase
        .from('products')
        .select(cols)
        .eq('company_id', session.company.id)
        .eq('active', true)
        .like('barcode', `%${digits}%`)
        .limit(30),
      supabase
        .from('product_barcodes')
        .select('product_id, barcode')
        .eq('company_id', session.company.id)
        .like('barcode', `%${digits}%`)
        .limit(30),
    ]);
    const hits = new Map<string, ProductHit>();
    for (const p of (main ?? []) as ProductHit[]) hits.set(p.id, p);
    const extra = ((other ?? []) as { product_id: string; barcode: string }[]).filter(
      (r) => !hits.has(r.product_id),
    );
    if (extra.length) {
      const { data } = await supabase
        .from('products')
        .select(cols)
        .in(
          'id',
          extra.map((r) => r.product_id),
        )
        .eq('active', true);
      for (const p of (data ?? []) as ProductHit[]) {
        const codes = extra.filter((r) => r.product_id === p.id).map((r) => r.barcode);
        hits.set(p.id, { ...p, codes });
      }
    }
    if (hits.size) {
      const ends = (p: ProductHit) =>
        [p.barcode ?? '', ...(p.codes ?? [])].some((c) => c.endsWith(digits)) ? 0 : 1;
      return [...hits.values()].sort((a, b) => ends(a) - ends(b)).slice(0, 15);
    }
  }
  // By words, in any order, each by its stem: "ფროში ბროწეულის" finds
  // "ფროშის … – ბროწეული" (Georgian case endings differ from the name's).
  // The accounting program's name ("ნომენკლატურა") is searched the same way.
  const byField = (field: 'name' | 'alt_name') => {
    let q2 = supabase
      .from('products')
      .select(field === 'name' ? cols : `${cols}, alt_name`)
      .eq('company_id', session.company.id)
      .eq('active', true);
    for (const stem of nameStems(q)) q2 = q2.ilike(field, `%${stem}%`);
    return q2.order('name').limit(12);
  };
  const [{ data }, alt2] = await Promise.all([byField('name'), byField('alt_name')]);
  const hits = new Map<string, ProductHit>();
  for (const p of (data ?? []) as unknown as ProductHit[]) hits.set(p.id, p);
  // Before migration 0079 the column is not there: the second search fails quietly.
  for (const p of (alt2.error ? [] : (alt2.data ?? [])) as unknown as ProductHit[])
    if (!hits.has(p.id)) hits.set(p.id, p);
  return [...hits.values()].slice(0, 12);
}

export type EntryInput = {
  productId: string | null;
  /** Counting without a product list: a scanned barcode that is not known yet. */
  newBarcode?: string | null;
  newName?: string | null;
  /** New product's unit (ცალი, კგ, ლ, ყუთი…) and variant (ზომა, ფერი, გემო). */
  newUnit?: string | null;
  newVariant?: string | null;
  /** New product's factory serial, group (category) and a free comment. */
  newSerial?: string | null;
  newGroup?: string | null;
  newNote?: string | null;
  /** Storage path of the new product's photo (stocktake-media). */
  newPhoto?: string | null;
  /** The line's photos after the first, and what a photo's count proposed (0117). */
  morePhotos?: string[];
  photoQty?: number | null;
  unknownLabel: string | null;
  quantity: number;
  boxes: number | null;
  perBox: number | null;
  /** Expiry-date count: YYYY-MM-DD, or null when the date is unknown. */
  expiryDate?: string | null;
  /** The phone's own key of this line (0097): sent twice, it is written once. */
  clientKey?: string;
};

export async function addEntry(
  stocktakeId: string,
  locationId: string,
  input: EntryInput,
): Promise<FormState> {
  const session = await requireSession();
  if (!session.canWrite) return { error: 'შენს როლს დათვლა არ შეუძლია.' };
  if (!Number.isFinite(input.quantity) || input.quantity < 0)
    return { error: 'რაოდენობა არასწორია.' };
  const supabase = await createClient();

  // A shelf's own QR read by mistake must not become a product.
  const newCodeTyped = input.newBarcode?.trim();
  if (!input.productId && newCodeTyped) {
    const { data: shelf } = await supabase
      .from('locations')
      .select('id')
      .ilike('code', newCodeTyped)
      .limit(1)
      .maybeSingle();
    if (shelf) return { error: `„${newCodeTyped}“ თაროს კოდია, პროდუქტი არ არის.` };
  }

  // New product's group: an existing category of the company, or a new one.
  let categoryId: string | null = null;
  const group = input.newGroup?.trim();
  if (!input.productId && group) {
    const { data: cat } = await supabase
      .from('categories')
      .select('id')
      .eq('company_id', session.company.id)
      .ilike('name', group)
      .limit(1)
      .maybeSingle<{ id: string }>();
    categoryId = cat?.id ?? null;
    if (!categoryId) {
      const { data: made } = await supabase
        .from('categories')
        .insert({ company_id: session.company.id, name: group })
        .select('id')
        .single<{ id: string }>();
      categoryId = made?.id ?? null;
    }
  }
  const description =
    [input.newSerial?.trim() && `სერიული №: ${input.newSerial.trim()}`, input.newNote?.trim()]
      .filter(Boolean)
      .join('\n') || null;

  // A new barcode becomes a product on the spot, so the next scan finds it.
  // No barcode but a name: the product gets a code of its own (N-…).
  if (!input.productId && !input.newBarcode?.trim() && input.newName?.trim()) {
    const { data: made, error: pErr } = await supabase
      .from('products')
      .insert({
        company_id: session.company.id,
        sku: `N-${Date.now().toString(36).toUpperCase()}`,
        barcode: null,
        name: input.newName.trim(),
        variant: input.newVariant?.trim() || null,
        unit: input.newUnit?.trim() || 'ცალი',
        category_id: categoryId,
        description,
        image_url: input.newPhoto ?? null,
      })
      .select('id')
      .single<{ id: string }>();
    if (pErr) return { error: pErr.message };
    input.productId = made.id;
  }
  if (!input.productId && input.newBarcode?.trim()) {
    const barcode = input.newBarcode.trim();
    const { data: existing } = await supabase
      .from('products')
      .select('id')
      .eq('company_id', session.company.id)
      .or(
        barcodeVariants(barcode.replace(/[,()%]/g, ''))
          .flatMap((v) => [`barcode.eq.${v}`, `sku.eq.${v}`])
          .join(','),
      )
      .limit(1)
      .maybeSingle<{ id: string }>();
    const [alt] = existing ? [] : await altBarcodeProducts(supabase, session.company.id, barcode);
    if (existing || alt) input.productId = existing?.id ?? alt;
    else {
      const { data: made, error: pErr } = await supabase
        .from('products')
        .insert({
          company_id: session.company.id,
          sku: barcode,
          barcode,
          name: input.newName?.trim() || `ახალი · ${barcode}`,
          variant: input.newVariant?.trim() || null,
          unit: input.newUnit?.trim() || 'ცალი',
          category_id: categoryId,
          description,
          image_url: input.newPhoto ?? null,
        })
        .select('id')
        .single<{ id: string }>();
      if (pErr) return { error: pErr.message };
      input.productId = made.id;
    }
  }
  if (!input.productId && !input.unknownLabel?.trim())
    return { error: 'აირჩიე პროდუქტი ან აღწერე.' };

  const table = (await secondOpen(supabase, stocktakeId, locationId, session.userId))
    ? 'stocktake_second_entries'
    : 'stocktake_entries';

  // A line with the phone's key is written once by that key (0097). A phone still
  // on the old version sends none: there the same line within 3 s is one line.
  const clientKey = isUuid(input.clientKey) ? input.clientKey : null;
  if (!clientKey && input.productId) {
    const { data: twin } = await supabase
      .from(table)
      .select('id')
      .eq('stocktake_id', stocktakeId)
      .eq('location_id', locationId)
      .eq('product_id', input.productId)
      .eq('quantity', input.quantity)
      .eq('counter_id', session.userId)
      .gte('created_at', new Date(Date.now() - 3000).toISOString())
      .limit(1);
    if (twin?.length) return { notice: 'ჩაიწერა' };
  }

  const { error } = await supabase.from(table).insert({
    company_id: session.company.id,
    stocktake_id: stocktakeId,
    location_id: locationId,
    product_id: input.productId,
    unknown_label: input.productId ? null : input.unknownLabel!.trim(),
    quantity: input.quantity,
    boxes: input.boxes,
    per_box: input.perBox,
    expiry_date:
      input.expiryDate && /^\d{4}-\d{2}-\d{2}$/.test(input.expiryDate) ? input.expiryDate : null,
    counter_id: session.userId,
    // The photo taken for this very line (new product) stays with the line.
    photo_path: input.newPhoto ?? null,
    ...lineExtras(session.company.id, input.morePhotos, input.photoQty),
    client_key: clientKey,
  });
  // Already here: the first try arrived and only its answer was lost.
  if (clientKey && error?.code === '23505' && error.message.includes('client_key'))
    return { notice: 'ჩაიწერა' };
  if (error)
    return {
      error: error.message.includes('stage is closed')
        ? LOCKED_NOTE
        : error.message.includes('closed')
          ? 'ინვენტარიზაცია დახურულია.'
          : error.message.includes('frozen')
            ? 'ეს პროდუქტი ამ თაროზე გაყინულია — გადათვლის შემდეგაც არ დაემთხვა. შეცვლა მენეჯერს შეუძლია.'
            : error.message,
    };
  // A product without a picture gets this one (0101); the line is saved either way.
  if (input.newPhoto && table === 'stocktake_entries')
    await supabase.rpc('keep_product_photo', {
      p_stocktake: stocktakeId,
      p_product: input.productId,
    });
  revalidatePath(`/count/${stocktakeId}/${locationId}`);
  return { notice: 'ჩაიწერა' };
}

/**
 * A counter's "the name does not match the item" (Giorgi, 16.12): one open
 * flag per product, listed for managers at /manage/names. Needs 0089.
 */
export async function flagProductName(
  productId: string,
  stocktakeId?: string,
  locationId?: string,
): Promise<FormState> {
  const session = await requireSession();
  const supabase = await createClient();
  const { error } = await supabase.from('product_name_flags').insert({
    company_id: session.company.id,
    product_id: productId,
    stocktake_id: stocktakeId ?? null,
    location_id: locationId ?? null,
    flagged_by: session.userId,
  });
  // Already flagged (one open flag per product) is fine.
  if (error && error.code !== '23505') return { error: 'ვერ გაიგზავნა — სცადე მოგვიანებით.' };
  return {};
}

/** The product's photo (taken when it was added), for "🖼 photo" while counting. */
export async function productPhoto(productId: string): Promise<string | null> {
  await requireSession();
  const supabase = await createClient();
  const { data: p } = await supabase
    .from('products')
    .select('image_url')
    .eq('id', productId)
    .maybeSingle<{ image_url: string | null }>();
  let path = p?.image_url ?? null;
  if (!path) {
    const { data: e } = await supabase
      .from('stocktake_entries')
      .select('photo_path')
      .eq('product_id', productId)
      .not('photo_path', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ photo_path: string }>();
    path = e?.photo_path ?? null;
  }
  if (!path) {
    const { data: own } = await supabase
      .from('product_photos')
      .select('path')
      .eq('product_id', productId)
      .eq('bad', false)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ path: string }>();
    path = own?.path ?? null;
  }
  if (!path) return null;
  if (/^https?:\/\//.test(path)) return path;
  const { data } = await supabase.storage.from('stocktake-media').createSignedUrl(path, 60 * 30);
  return data?.signedUrl ?? null;
}

export type RecheckItem = {
  product_id: string;
  product_name: string;
  sku: string;
  status: 'recount' | 'frozen';
  attempts: number;
};

/**
 * Closing a zone compares it with the book (database function, so the book
 * never reaches the phone). Items that do not match come back for recount;
 * after three failed recounts they freeze. With nothing left to recount the
 * zone is done and the counter goes back to the zone list.
 */
export async function closeZone(stocktakeId: string, locationId: string): Promise<void> {
  await requireSession();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('close_stocktake_zone', {
    p_stocktake: stocktakeId,
    p_location: locationId,
  });
  if (error) throw new Error(error.message);
  revalidatePath(`/count/${stocktakeId}`);
  revalidatePath(`/count/${stocktakeId}/${locationId}`);
  const recount = ((data ?? []) as RecheckItem[]).some((r) => r.status === 'recount');
  if (!recount) redirect(`/count/${stocktakeId}/${locationId}/done`, RedirectType.replace);
}

/**
 * The recount list in one step: every quantity typed in is saved (replacing
 * the earlier lines for that item), then the shelf is checked against the book
 * again. Items left empty count as not found (0).
 */
export async function recountAll(
  stocktakeId: string,
  locationId: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requireSession();
  const supabase = await createClient();
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith('qty:')) continue;
    const productId = key.slice(4);
    const raw = String(value).trim();
    const qty = raw === '' ? 0 : Number(raw.replace(',', '.'));
    if (!Number.isFinite(qty) || qty < 0) return { error: 'რაოდენობა არასწორია.' };
    const { error: delError } = await supabase
      .from('stocktake_entries')
      .delete()
      .eq('stocktake_id', stocktakeId)
      .eq('location_id', locationId)
      .eq('product_id', productId);
    if (delError)
      return {
        error: delError.message.includes('frozen') ? 'ეს პოზიცია გაყინულია.' : delError.message,
      };
    const { error } = await supabase.from('stocktake_entries').insert({
      company_id: session.company.id,
      stocktake_id: stocktakeId,
      location_id: locationId,
      product_id: productId,
      quantity: qty,
      counter_id: session.userId,
      recounted: true,
    });
    if (error)
      return { error: error.message.includes('frozen') ? 'ეს პოზიცია გაყინულია.' : error.message };
  }
  await closeZone(stocktakeId, locationId); // checks again; redirects when nothing is left
  return { notice: 'ok' };
}

/** A recount replaces the counter's earlier lines for that item on this shelf. */
export async function recountItem(
  stocktakeId: string,
  locationId: string,
  productId: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requireSession();
  // Expiry-date count: one line per batch, sent as JSON [{ qty, expiry }].
  let lines: { qty: number; expiry: string | null }[];
  const batches = formData.get('batches');
  if (batches) {
    try {
      lines = (JSON.parse(String(batches)) as { qty: unknown; expiry: unknown }[])
        .map((b) => ({
          qty: Number(b.qty),
          expiry:
            typeof b.expiry === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.expiry) ? b.expiry : null,
        }))
        .filter((b) => Number.isFinite(b.qty) && b.qty >= 0);
    } catch {
      return { error: 'მონაცემები ვერ წავიკითხე.' };
    }
    if (!lines.length) return { error: 'ჩაწერე რაოდენობა.' };
  } else {
    const qty = Number(String(formData.get('qty') ?? '').replace(',', '.'));
    if (String(formData.get('qty') ?? '').trim() === '' || !Number.isFinite(qty) || qty < 0) {
      return { error: 'ჩაწერე რაოდენობა.' };
    }
    lines = [{ qty, expiry: null }];
  }
  const supabase = await createClient();
  const { error: delError } = await supabase
    .from('stocktake_entries')
    .delete()
    .eq('stocktake_id', stocktakeId)
    .eq('location_id', locationId)
    .eq('product_id', productId);
  if (delError)
    return {
      error: delError.message.includes('frozen') ? 'ეს პოზიცია გაყინულია.' : delError.message,
    };
  const { error } = await supabase.from('stocktake_entries').insert(
    lines.map((l) => ({
      company_id: session.company.id,
      stocktake_id: stocktakeId,
      location_id: locationId,
      product_id: productId,
      quantity: l.qty,
      expiry_date: l.expiry,
      counter_id: session.userId,
      recounted: true,
    })),
  );
  if (error)
    return { error: error.message.includes('frozen') ? 'ეს პოზიცია გაყინულია.' : error.message };
  revalidatePath(`/count/${stocktakeId}/${locationId}`);
  return { notice: 'დადასტურდა' };
}

export type BookRow = {
  code: string;
  barcode: string;
  name: string;
  location: string;
  qty: number;
  /** null = no price given (the last known price stays); 0 = cleared by "0" or a dash. */
  cost: number | null;
  unit: string;
  /** YYYY-MM-DD; expiry-date counts keep the book per batch. */
  expiry?: string | null;
  /** Product group (category), e.g. სასმელები. */
  group?: string;
  /** Another barcode of the same product (another supplier, an old pack). */
  barcode2?: string;
  /** The name in the accounting program ("ნომენკლატურა"), when it differs. */
  altName?: string;
  /** The maker (მწარმოებელი); kept as the product's brand. */
  brand?: string;
  /** The supplier (მომწოდებელი); may change between loads, every one is kept. */
  supplier?: string;
};

/**
 * A quantity over the shelves a product had, in the same shares: whole units
 * stay whole and the biggest shelf takes the rest.
 */
function spreadOver(qty: number, shelves: { location_id: string; qty: number }[]) {
  const list = shelves.filter((s) => s.qty > 0).sort((a, b) => a.qty - b.qty);
  if (!list.length) return [[shelves[0]?.location_id ?? null, qty]] as [string | null, number][];
  const total = list.reduce((s, x) => s + x.qty, 0);
  const whole = Number.isInteger(qty);
  let given = 0;
  return list.map((x, i): [string | null, number] => {
    if (i === list.length - 1) return [x.location_id, Math.round((qty - given) * 1000) / 1000];
    const q = whole
      ? Math.floor((qty * x.qty) / total)
      : Math.round((qty * x.qty * 1000) / total) / 1000;
    given += q;
    return [x.location_id, q];
  });
}

/** Units as people write them → one spelling. Pieces are the default. */
const NUMERIC = /^[\d.,\s]+$/;

function normUnit(u: string): string {
  const v = u.trim().toLowerCase().replace(/\.$/, '');
  if (!v || ['ც', 'ცალი', 'pcs', 'pc', 'шт', 'ea', 'unit'].includes(v)) return 'ცალი';
  if (['კგ', 'kg', 'кг'].includes(v)) return 'კგ';
  if (['გრ', 'g', 'гр', 'г'].includes(v)) return 'გრ';
  if (['ლ', 'ლიტრი', 'l', 'л'].includes(v)) return 'ლ';
  if (['მ', 'm', 'м'].includes(v)) return 'მ';
  if (['კოლოფი', 'ყუთი', 'box', 'кор', 'уп'].includes(v)) return 'ყუთი';
  return u.trim();
}

/**
 * Loads the book balance for a stocktake (owners/admins). Products and shelves
 * that are not in the system yet are created from the file, so a client's
 * export can be used as it is. Loading again replaces the previous book.
 */
/**
 * Loads a book file. Large files come in parts (the browser sends ~1 000 rows
 * at a time): the first part replaces the old book, the rest are appended.
 */
type Sb = Awaited<ReturnType<typeof createClient>>;

/** A request the busy database gave up on is sent again, twice at most. */
async function whenBusy<R extends { error: { message: string } | null }>(
  ask: () => PromiseLike<R>,
): Promise<R> {
  let res = await ask();
  for (let n = 1; n <= 2 && res.error && isTemporary(res.error.message); n++) {
    await new Promise((r) => setTimeout(r, 1500 * n));
    res = await ask();
  }
  return res;
}

/**
 * Many products changed in one request each 500 (upsert on id), not one
 * request per product (16.12: a 6 700-line book took 1–2 minutes). Every row
 * carries id, company_id, sku and name, so the upsert is only ever an update.
 */
async function updateProducts(
  supabase: Sb,
  rows: ({ id: string; company_id: string; sku: string; name: string } & Record<string, unknown>)[],
): Promise<Set<string>> {
  const ok = new Set<string>();
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    const { error } = await supabase.from('products').upsert(part, { onConflict: 'id' });
    if (!error) for (const x of part) ok.add(x.id);
  }
  return ok;
}

/**
 * The file's codes → product ids: by article (SKU), then barcode, then a
 * product's other barcodes. Codes found only among other barcodes are
 * returned apart: such a match is enough for the quantity, but it must not
 * rename the product (16.12: in-house codes reused in Balance renamed
 * Zedazeni lemonades to cups and salami).
 */
async function matchBookCodes(supabase: Sb, company: string, codes: string[]) {
  const products = new Map<string, string>();
  const viaAlt = new Set<string>();
  for (let i = 0; i < codes.length; i += 500) {
    const chunk = codes.slice(i, i + 500);
    const [{ data: bySku }, { data: byBarcode }, { data: alt }] = await Promise.all([
      supabase.from('products').select('id, sku').eq('company_id', company).in('sku', chunk),
      supabase
        .from('products')
        .select('id, barcode')
        .eq('company_id', company)
        .in('barcode', chunk),
      supabase
        .from('product_barcodes')
        .select('product_id, barcode')
        .eq('company_id', company)
        .in('barcode', chunk),
    ]);
    for (const p of byBarcode ?? []) if (p.barcode) products.set(p.barcode, p.id);
    for (const p of bySku ?? []) products.set(p.sku, p.id);
    for (const a of alt ?? [])
      if (!products.has(a.barcode as string)) {
        products.set(a.barcode as string, a.product_id as string);
        viaAlt.add(a.barcode as string);
      }
  }
  return { products, viaAlt };
}

/** Words of a name, for telling a re-spelling from a different product. */
function nameWords(n: string) {
  return new Set(
    n
      .toLowerCase()
      .replace(/["'„“”«»/\\()*,.;:!?]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !/^[\d.,%]+[a-zა-ჰ]*$/.test(w)),
  );
}

/** True when the new name shares no real word with the old one. */
function isOtherProduct(from: string, to: string) {
  const a = nameWords(from);
  const b = nameWords(to);
  if (!a.size || !b.size) return false;
  for (const w of a) if (b.has(w)) return false;
  // "ლიმონათი" vs "ლიმონათის": a shared stem counts as the same word.
  for (const w of a)
    for (const x of b) if (w.slice(0, 5) === x.slice(0, 5) && w.length >= 5) return false;
  return true;
}

export type NameChange = { code: string; from: string; to: string; other: boolean };

/**
 * Before a book upload (Giorgi, 16.12): which product names and suppliers
 * the file would change. Names that look like another product altogether are
 * marked; the manager chooses to update the names or load quantities only.
 */
export async function previewBookNames(
  rows: Pick<BookRow, 'code' | 'barcode' | 'name' | 'altName' | 'supplier'>[],
): Promise<{
  error?: string;
  renames: number;
  others: number;
  suppliers: number;
  examples: NameChange[];
}> {
  const session = await requireSession();
  const none = { renames: 0, others: 0, suppliers: 0, examples: [] };
  if (!isManager(session.profile.role)) return { ...none, error: 'მხოლოდ მენეჯერი.' };
  const supabase = await createClient();
  const company = session.company.id;
  const clean = rows
    .map((r) => ({
      barcode: r.barcode.trim(),
      code: r.code.trim() || r.barcode.trim(),
      name: r.name.trim() || (r.altName ?? '').trim(),
      supplier: (r.supplier ?? '').trim(),
    }))
    .filter((r) => r.code);
  const codes = [...new Set(clean.flatMap((r) => [r.code, r.barcode]).filter(Boolean))];
  const { products, viaAlt } = await matchBookCodes(supabase, company, codes);
  const want = new Map<string, { code: string; name: string; supplier: string }>();
  for (const r of clean) {
    const key = products.has(r.code) ? r.code : r.barcode;
    const id = products.get(key);
    if (!id || viaAlt.has(key)) continue;
    if (r.name && r.name !== r.code && r.name !== r.barcode)
      want.set(id, { code: r.barcode || r.code, name: r.name, supplier: r.supplier });
    else if (r.supplier)
      want.set(id, { code: r.barcode || r.code, name: '', supplier: r.supplier });
  }
  const ids = [...want.keys()];
  let renames = 0;
  let others = 0;
  let suppliers = 0;
  const examples: NameChange[] = [];
  const small: NameChange[] = [];
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await supabase
      .from('products')
      .select('id, name, supplier')
      .eq('company_id', company)
      .in('id', ids.slice(i, i + 300));
    for (const p of (data ?? []) as { id: string; name: string; supplier: string | null }[]) {
      const w = want.get(p.id)!;
      if (w.supplier && p.supplier && w.supplier !== p.supplier) suppliers++;
      if (!w.name || w.name === p.name) continue;
      renames++;
      const other = isOtherProduct(p.name, w.name);
      if (other) {
        others++;
        if (examples.length < 30) examples.push({ code: w.code, from: p.name, to: w.name, other });
      } else if (small.length < 10) small.push({ code: w.code, from: p.name, to: w.name, other });
    }
  }
  return { renames, others, suppliers, examples: [...examples, ...small].slice(0, 40) };
}

/** A whole upload's names back (Giorgi, 16.12). Needs migration 0089. */
export async function revertNameUpload(
  uploadId: string,
): Promise<FormState & { reverted?: number }> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return { error: 'მხოლოდ მენეჯერი.' };
  const supabase = await createClient();
  const company = session.company.id;
  const { data, error } = await supabase
    .from('product_name_log')
    .select('id, product_id, old_name, new_name')
    .eq('company_id', company)
    .eq('upload_id', uploadId)
    .is('reverted_at', null);
  if (error) return { error: 'სახელების ისტორია ჯერ არ არის ჩართული (მიგრაცია 0089).' };
  let reverted = 0;
  const rows = (data ?? []) as {
    id: string;
    product_id: string;
    old_name: string;
    new_name: string;
  }[];
  for (let j = 0; j < rows.length; j += 25)
    await Promise.all(
      rows.slice(j, j + 25).map(async (x) => {
        // Only if nobody renamed it again since.
        const { data: upd } = await supabase
          .from('products')
          .update({ name: x.old_name })
          .eq('id', x.product_id)
          .eq('company_id', company)
          .eq('name', x.new_name)
          .select('id');
        if (upd?.length) {
          reverted++;
          await supabase
            .from('product_name_log')
            .update({ reverted_at: new Date().toISOString() })
            .eq('id', x.id);
        }
      }),
    );
  revalidatePath('/manage/names');
  return { notice: `დაბრუნდა ${reverted} სახელი`, reverted };
}

export async function importBook(
  stocktakeId: string,
  rows: BookRow[],
  append = false,
  /** 'keep': quantities only, names and suppliers stay (16.12). */
  names: 'update' | 'keep' = 'update',
  /** One id for all parts of one upload: its renames can be put back together. */
  uploadId?: string,
): Promise<
  FormState & {
    lines?: number;
    created?: number;
    shelves?: number;
    renamed?: number;
    renamedExamples?: { from: string; to: string }[];
  }
> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return { error: 'ნაშთს მხოლოდ მენეჯერი ტვირთავს.' };
  // The barcode stands in for the code when the file has no article number.
  const clean = rows
    .map((r) => {
      const barcode = r.barcode.trim();
      return {
        ...r,
        barcode,
        code: r.code.trim() || barcode,
        name: r.name.trim(),
        // "0" or a bare dash in the file means the item has no shelf.
        location: /^(0+|[-–—]+)$/.test(r.location.trim()) ? '' : r.location.trim(),
        // A dash clears the shelf; an empty cell keeps the previous balance's one.
        clearShelf: /^(0+|[-–—]+)$/.test(r.location.trim()),
        // A number in the unit column is a price picked by mistake, not a unit.
        unit: NUMERIC.test(r.unit) ? 'ცალი' : normUnit(r.unit),
        unitGiven: r.unit.trim() !== '' && !NUMERIC.test(r.unit),
      };
    })
    .filter((r) => r.code && Number.isFinite(r.qty));
  if (!clean.length)
    return { error: 'ფაილში ხაზი ვერ ვიპოვე: საჭიროა შტრიხკოდი (ან კოდი) და ნაშთი.' };
  if (clean.length > 20000) return { error: 'ერთ ჯერზე მაქსიმუმ 20 000 ხაზი.' };

  const supabase = await createClient();
  const company = session.company.id;
  // A closed stocktake keeps the balance of its day.
  const { data: st } = await supabase
    .from('stocktakes')
    .select('status, kind')
    .eq('id', stocktakeId)
    .maybeSingle<{ status: string; kind: string }>();
  if (!st) return { error: 'ინვენტარიზაცია ვერ მოიძებნა.' };
  if (st.status !== 'open') return { error: 'დახურულ ინვენტარიზაციაში ნაშთი არ იცვლება.' };

  // Products: match by SKU, then by barcode; create the rest.
  const codes = [...new Set(clean.flatMap((r) => [r.code, r.barcode]).filter(Boolean))];
  const { products, viaAlt } = await matchBookCodes(supabase, company, codes);
  const known = (r: { code: string; barcode: string }) =>
    products.get(r.code) ?? (r.barcode ? products.get(r.barcode) : undefined);
  // Matched only by another barcode: the quantity counts, the names do not.
  const byAltOnly = (r: { code: string; barcode: string }) =>
    products.has(r.code) ? viaAlt.has(r.code) : !!r.barcode && viaAlt.has(r.barcode);
  const keepNames = names === 'keep';
  const firstByCode = new Map<string, (typeof clean)[number]>();
  for (const r of clean) if (!known(r) && !firstByCode.has(r.code)) firstByCode.set(r.code, r);
  const missing = [...firstByCode.values()];
  for (let i = 0; i < missing.length; i += 500) {
    const chunk = missing.slice(i, i + 500).map((r) => ({
      company_id: company,
      sku: r.code,
      barcode: r.barcode || null,
      // No name in the file: the accounting name, else the code.
      name: r.name || (r.altName ?? '').trim() || r.code,
      unit: r.unit,
    }));
    const { data, error } = await supabase.from('products').insert(chunk).select('id, sku');
    if (error) return { error: `პროდუქტების დამატება ვერ მოხერხდა: ${error.message}` };
    for (const p of data ?? []) products.set(p.sku, p.id);
  }
  // Groups: the file's group names become categories; every product in the file gets its group.
  const groupNames = [...new Set(clean.map((r) => (r.group ?? '').trim()).filter(Boolean))];
  if (groupNames.length) {
    const cats = new Map<string, string>();
    const { data: have } = await supabase
      .from('categories')
      .select('id, name')
      .eq('company_id', company);
    for (const c of have ?? []) cats.set(c.name.trim().toLowerCase(), c.id);
    const toMake = groupNames.filter((g) => !cats.has(g.toLowerCase()));
    if (toMake.length) {
      const { data: made } = await supabase
        .from('categories')
        .insert(toMake.map((name) => ({ company_id: company, name })))
        .select('id, name');
      for (const c of made ?? []) cats.set(c.name.trim().toLowerCase(), c.id);
    }
    const byCat = new Map<string, Set<string>>();
    for (const r of clean) {
      const g = (r.group ?? '').trim().toLowerCase();
      const id = known(r);
      const cat = g ? cats.get(g) : undefined;
      if (id && cat) byCat.set(cat, (byCat.get(cat) ?? new Set()).add(id));
    }
    for (const [cat, ids] of byCat) {
      const list = [...ids];
      for (let i = 0; i < list.length; i += 300)
        await supabase
          .from('products')
          .update({ category_id: cat })
          .in('id', list.slice(i, i + 300));
    }
  }

  // The book file is the accounting's list: its name replaces the product's
  // (a short or temporary name typed while counting, or only the code).
  // No name column: the accounting name (ნომენკლატურა) stands in. Renamed
  // products are reported back (count and a few examples, old → new).
  const renamed: { from: string; to: string }[] = [];
  let renamedCount = 0;
  const log: { product_id: string; old_name: string; new_name: string }[] = [];
  {
    const named = new Map<string, string>();
    if (!keepNames)
      for (const r of clean) {
        const id = known(r);
        const nm = r.name || (r.altName ?? '').trim();
        if (id && !byAltOnly(r) && nm && nm !== r.code && nm !== r.barcode) named.set(id, nm);
      }

    const ids = [...named.keys()];
    for (let i = 0; i < ids.length; i += 300) {
      const { data } = await supabase
        .from('products')
        .select('id, name, sku, barcode')
        .in('id', ids.slice(i, i + 300));
      // 25 at a time, not one after another (a first upload can rename thousands).
      const todo = (data ?? []).filter((p) => p.name !== named.get(p.id));
      const ok = await updateProducts(
        supabase,
        todo.map((p) => ({ id: p.id, company_id: company, sku: p.sku, name: named.get(p.id)! })),
      );
      for (const p of todo) {
        if (!ok.has(p.id)) continue;
        renamedCount++;
        log.push({ product_id: p.id, old_name: p.name, new_name: named.get(p.id)! });
        if (renamed.length < 8) renamed.push({ from: p.name, to: named.get(p.id)! });
      }
    }
  }

  // Every rename is kept, so an upload's names can be put back (0089).
  if (log.length)
    for (let i = 0; i < log.length; i += 500)
      await supabase.from('product_name_log').insert(
        log.slice(i, i + 500).map((x) => ({
          ...x,
          company_id: company,
          stocktake_id: stocktakeId,
          upload_id: uploadId ?? null,
        })),
      ); // before migration 0089 this fails quietly

  // The accounting name and the maker: kept on the product, shown and searched
  // while counting. Only what the file gives; an empty cell leaves it.
  {
    const extra = new Map<string, { alt_name?: string; brand?: string }>();
    for (const r of clean) {
      const id = known(r);
      if (!id || keepNames || byAltOnly(r)) continue;
      const alt = (r.altName ?? '').trim();
      const brand = (r.brand ?? '').trim();
      const v: { alt_name?: string; brand?: string } = {};
      if (alt && alt !== r.name) v.alt_name = alt;
      if (brand) v.brand = brand;
      if (Object.keys(v).length) extra.set(id, v);
    }
    const ids = [...extra.keys()];
    for (let i = 0; i < ids.length; i += 300) {
      const part = ids.slice(i, i + 300);
      const { data, error } = await supabase
        .from('products')
        .select('id, sku, name, alt_name, brand')
        .in('id', part);
      if (error) break; // before migration 0079
      const todo = (data ?? []).filter((p) => {
        const v = extra.get(p.id as string)!;
        return (
          (v.alt_name !== undefined && v.alt_name !== p.alt_name) ||
          (v.brand !== undefined && v.brand !== p.brand)
        );
      });
      await updateProducts(
        supabase,
        todo.map((p) => ({
          id: p.id as string,
          company_id: company,
          sku: p.sku as string,
          name: p.name as string,
          alt_name: p.alt_name ?? null,
          brand: p.brand ?? null,
          ...extra.get(p.id as string)!,
        })),
      );
    }
  }

  // The supplier: the product's current one, and a log of every supplier it
  // has had (Giorgi, 04.12). Skipped before migration 0080.
  {
    const sup = new Map<string, string>();
    for (const r of clean) {
      const id = known(r);
      const v = (r.supplier ?? '').trim();
      if (id && v && !keepNames && !byAltOnly(r)) sup.set(id, v);
    }
    const ids = [...sup.keys()];
    const now = new Date().toISOString();
    for (let i = 0; i < ids.length; i += 300) {
      const part = ids.slice(i, i + 300);
      const { data, error } = await supabase
        .from('products')
        .select('id, sku, name, supplier')
        .in('id', part)
        .eq('company_id', company);
      if (error) break; // before migration 0080
      const changed = (data ?? []).filter((p) => p.supplier !== sup.get(p.id as string));
      await updateProducts(
        supabase,
        changed.map((p) => ({
          id: p.id as string,
          company_id: company,
          sku: p.sku as string,
          name: p.name as string,
          supplier: sup.get(p.id as string)!,
        })),
      );
      await supabase.from('product_supplier_log').upsert(
        part.map((id) => ({
          company_id: company,
          product_id: id,
          supplier: sup.get(id)!,
          last_seen: now,
        })),
        { onConflict: 'company_id,product_id,supplier' },
      );
    }
  }

  // The file's second barcode becomes one of the product's other barcodes
  // (skipped when it is the product's own code or another product's barcode).
  {
    const pairs = new Map<string, string>();
    for (const r of clean) {
      const id = known(r);
      if (!id) continue;
      // Several other barcodes in one cell, separated by commas or ";" (16.12).
      for (const b2 of (r.barcode2 ?? '').split(/[,;]+/).map((x) => x.trim()))
        if (b2.length >= 3 && b2 !== r.barcode && b2 !== r.code) pairs.set(b2, id);
    }
    const codes2 = [...pairs.keys()];
    for (let i = 0; i < codes2.length; i += 500) {
      const chunk = codes2.slice(i, i + 500);
      const { data: taken } = await supabase
        .from('products')
        .select('barcode')
        .eq('company_id', company)
        .in('barcode', chunk);
      const own = new Set((taken ?? []).map((t) => t.barcode as string));
      const rows2 = chunk
        .filter((b) => !own.has(b))
        .map((barcode) => ({ company_id: company, product_id: pairs.get(barcode)!, barcode }));
      if (rows2.length)
        await supabase
          .from('product_barcodes')
          .upsert(rows2, { onConflict: 'company_id,barcode', ignoreDuplicates: true });
    }
  }

  // A unit given in the file updates existing products too.
  const unitUpdates = new Map<string, string>();
  for (const r of clean) {
    const id = known(r);
    if (id && r.unitGiven) unitUpdates.set(id, r.unit);
  }
  const byUnit = new Map<string, string[]>();
  for (const [id, unit] of unitUpdates) byUnit.set(unit, [...(byUnit.get(unit) ?? []), id]);
  for (const [unit, ids] of byUnit) {
    for (let i = 0; i < ids.length; i += 300) {
      await supabase
        .from('products')
        .update({ unit })
        .in('id', ids.slice(i, i + 300));
    }
  }

  // Shelves: match by code; create the rest.
  const locCodes = [...new Set(clean.map((r) => r.location).filter(Boolean))];
  const locations = new Map<string, string>();
  let newShelves = 0;
  if (locCodes.length) {
    for (let i = 0; i < locCodes.length; i += 500) {
      const { data } = await supabase
        .from('locations')
        .select('id, code')
        .eq('company_id', company)
        .in('code', locCodes.slice(i, i + 500));
      for (const l of data ?? []) locations.set(l.code, l.id);
    }
    const newLocs = locCodes
      .filter((c) => !locations.has(c))
      .map((code) => ({ company_id: company, code, name: code, kind: 'shelf' as const }));
    newShelves = newLocs.length;
    if (newLocs.length) {
      const { data: made, error } = await supabase
        .from('locations')
        .insert(newLocs)
        .select('id, code');
      if (error) return { error: `თაროების დამატება ვერ მოხერხდა: ${error.message}` };
      for (const l of made ?? []) locations.set(l.code, l.id);
    }
  }

  // Stock count, a line with an empty shelf cell: the shelves the previous
  // balance gave this product stay, its new quantity spread over them in the
  // same shares (whole units stay whole). A dash clears the shelf (Giorgi, 02.12).
  const keepShelves = new Map<string, { location_id: string; qty: number }[]>();
  if (!append && st.kind === 'stock') await supabase.rpc('log_book', { p_stocktake: stocktakeId });
  const keepIds = [
    ...new Set(clean.filter((r) => !r.location && !r.clearShelf).map((r) => known(r)!)),
  ];
  if (st.kind === 'stock' && keepIds.length) {
    const { data: last } = await supabase
      .from('stocktake_book_log')
      .select('version_id')
      .eq('company_id', company)
      .eq('stocktake_id', stocktakeId)
      .not('version_id', 'is', null)
      .order('logged_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ version_id: string }>();
    if (last)
      for (let i = 0; i < keepIds.length; i += 300) {
        const { data } = await supabase
          .from('stocktake_book_log')
          .select('product_id, location_id, qty')
          .eq('company_id', company)
          .eq('version_id', last.version_id)
          .not('location_id', 'is', null)
          .in('product_id', keepIds.slice(i, i + 300));
        for (const l of data ?? []) {
          const list = keepShelves.get(l.product_id) ?? [];
          const had = list.find((x) => x.location_id === l.location_id);
          if (had) had.qty += Number(l.qty);
          else list.push({ location_id: l.location_id, qty: Number(l.qty) });
          keepShelves.set(l.product_id, list);
        }
      }
  }

  // An empty price cell (or no price column at all) keeps the product's last
  // known price from an earlier balance of this company; "0" or a dash in the
  // file overwrites it (Giorgi, 07.12).
  const lastPrice = new Map<string, number>();
  {
    const want = [...new Set(clean.filter((r) => r.cost == null).map((r) => known(r)!))];
    const seenAt = new Map<string, string>();
    const take = (pid: string, cost: number, at: string) => {
      if (at > (seenAt.get(pid) ?? '')) {
        seenAt.set(pid, at);
        lastPrice.set(pid, cost);
      }
    };
    // The company's last few balances first: they are found by index and hold
    // nearly every price. Only products missing there are looked up in the whole
    // history (116 000 lines and growing), newest first, one request. Reading
    // all of it for every product timed out and stopped the upload (23.12).
    const { data: vers } = want.length
      ? await supabase
          .from('stocktake_book_versions')
          .select('id')
          .eq('company_id', company)
          .neq('status', 'cancelled')
          .order('loaded_at', { ascending: false })
          .limit(4)
      : { data: [] };
    const recent = (vers ?? []).map((v) => v.id as string);
    const history = (ids: string[], versions: string[] | null) => {
      let q = supabase
        .from('stocktake_book_log')
        .select('product_id, unit_cost, loaded_at')
        .eq('company_id', company)
        .gt('unit_cost', 0)
        .in('product_id', ids);
      if (versions) q = q.in('version_id', versions);
      return q.order('loaded_at', { ascending: false, nullsFirst: false }).limit(1000);
    };
    for (let i = 0; i < want.length; i += 300) {
      const part = want.slice(i, i + 300);
      const { data: books, error: bErr } = await whenBusy(() =>
        supabase
          .from('stocktake_book')
          .select('product_id, unit_cost, created_at')
          .eq('company_id', company)
          .gt('unit_cost', 0)
          .in('product_id', part)
          .order('created_at', { ascending: false })
          .limit(1000),
      );
      if (bErr) return { error: `ფასები ვერ წავიკითხე: ${bErr.message}` };
      for (const b of books ?? [])
        take(b.product_id as string, Number(b.unit_cost), String(b.created_at ?? ''));
      for (const versions of [recent, null]) {
        // The last balances for everyone (a newer price wins), the history for the rest.
        const ids = versions ? part : part.filter((id) => !lastPrice.has(id));
        if (!ids.length || versions?.length === 0) continue;
        const { data, error } = await whenBusy(() => history(ids, versions));
        // Said out loud: lines without a price would read as "0 ₾".
        if (error) return { error: `ფასები ვერ წავიკითხე: ${error.message}` };
        for (const l of data ?? [])
          take(l.product_id as string, Number(l.unit_cost), String(l.loaded_at ?? ''));
      }
    }
  }

  // Same item on the same shelf twice in the file: add the quantities up.
  const merged = new Map<
    string,
    {
      product_id: string;
      location_id: string | null;
      book_qty: number;
      unit_cost: number | null;
      expiry_date: string | null;
    }
  >();
  for (const r of clean) {
    const product_id = known(r)!;
    const expiry_date = r.expiry && /^\d{4}-\d{2}-\d{2}$/.test(r.expiry) ? r.expiry : null;
    const kept = !r.location && !r.clearShelf ? keepShelves.get(product_id) : undefined;
    const spread = kept?.length ? spreadOver(r.qty, kept).filter(([, q]) => q !== 0) : [];
    const parts: [string | null, number][] = spread.length
      ? spread
      : [[r.location ? locations.get(r.location)! : (kept?.[0]?.location_id ?? null), r.qty]];
    for (const [location_id, qty] of parts) {
      const key = `${product_id}|${location_id ?? ''}|${expiry_date ?? ''}`;
      const prev = merged.get(key);
      if (prev) prev.book_qty += qty;
      else
        merged.set(key, {
          product_id,
          location_id,
          book_qty: qty,
          unit_cost: r.cost ?? lastPrice.get(product_id) ?? null,
          expiry_date,
        });
    }
  }

  if (!append) {
    // The previous balance is kept in the log ("it was in the first balance").
    // (A stock count logged it above, to read its shelves.)
    if (st.kind !== 'stock') await supabase.rpc('log_book', { p_stocktake: stocktakeId });
    const { error: delError } = await supabase
      .from('stocktake_book')
      .delete()
      .eq('stocktake_id', stocktakeId);
    if (delError) return { error: delError.message };
  }
  const lines = [...merged.values()].map((m) => ({
    ...m,
    company_id: company,
    stocktake_id: stocktakeId,
  }));
  for (let i = 0; i < lines.length; i += 1000) {
    // A timed-out insert left nothing, and the unique index refuses a second
    // copy of a line: safe to send again.
    const { error } = await whenBusy(() =>
      supabase.from('stocktake_book').insert(lines.slice(i, i + 1000)),
    );
    if (error) return { error: error.message };
  }
  revalidatePath(`/count/${stocktakeId}`);
  return {
    notice: `ჩაიტვირთა ${lines.length} ხაზი. ახალი პროდუქტი: ${missing.length}, ახალი თარო: ${newShelves}.`,
    lines: lines.length,
    created: missing.length,
    renamed: renamedCount,
    renamedExamples: renamed,
    shelves: newShelves,
  };
}

/**
 * The balance just loaded into an open stocktake goes to the other open
 * stocktakes of the same warehouse (closed ones keep the balance of their day).
 * Warns about open ones counted before today: their count now meets today's balance.
 */
export async function spreadBook(
  stocktakeId: string,
  fileName?: string,
): Promise<{ notice?: string; warn?: string }> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return {};
  const supabase = await createClient();
  // Products of shelves already counted in this count keep their shelves from
  // the previous balance; only quantity and price come from the new file (0074).
  // Until the migration is applied the call fails and nothing changes.
  const { data: kept } = await supabase.rpc('keep_counted_shelves', { p_stocktake: stocktakeId });
  // The balance just loaded becomes the stocktake's active version.
  const { error: vError } = await supabase.rpc('new_book_version', {
    p_stocktake: stocktakeId,
    p_file: fileName ?? null,
    p_note: null,
  });
  if (vError) return { warn: `ვერსია ვერ შეინახა: ${vError.message}` };
  const { data, error } = await supabase.rpc('spread_book', { p_from: stocktakeId });
  if (error) return { warn: `სხვა ღია ინვენტარიზაციებში ვერ განახლდა: ${error.message}` };
  const rows = (data ?? []) as { number: string; stale: boolean }[];
  const others = rows.length - 1;
  const stale = rows.filter((r) => r.stale).map((r) => r.number);
  return {
    notice:
      [
        Number(kept) > 0
          ? `${kept} პროდუქტს დათვლილ თაროებზე წინა ნაშთის თარო შეუნარჩუნდა (განახლდა რაოდენობა და ფასი).`
          : '',
        others > 0 ? `იგივე ნაშთი მიეცა ამ საწყობის კიდევ ${others} ღია ინვენტარიზაციას.` : '',
      ]
        .filter(Boolean)
        .join(' ') || undefined,
    warn: stale.length
      ? `${stale.join(', ')}-ში წინა დღეებში დათვლილი თაროებია — ახლა ახალ ნაშთს შეედარება.`
      : undefined,
  };
}

/** Signed links for the shelf photos/videos, for the ZIP download. */
export async function mediaForExport(
  stocktakeId: string,
  shelf: string,
  { training = false }: { training?: boolean } = {},
): Promise<{ name: string; url: string }[]> {
  const session = await requireSession();
  // Photos for training the shelf model: owners/admins only.
  if (training && session.profile.role !== 'owner' && session.profile.role !== 'admin') return [];
  const supabase = await createClient();
  let q = supabase
    .from('stocktake_media')
    .select(
      'path, kind, poster_path, created_at, locations (code), asset_checks (inv_no), stocktakes (branch)',
    )
    .eq('stocktake_id', stocktakeId)
    .order('created_at');
  if (shelf !== 'all') q = q.eq('location_id', shelf);
  if (training) q = q.eq('kind', 'photo');
  const { data } = await q.returns<
    {
      path: string;
      kind: string;
      poster_path: string | null;
      created_at: string;
      locations: { code: string } | null;
      asset_checks: { inv_no: string } | null;
      stocktakes: { branch: string | null } | null;
    }[]
  >();
  const counters = new Map<string, number>();
  const sign = async (path: string) =>
    (await supabase.storage.from('stocktake-media').createSignedUrl(path, 60 * 30)).data
      ?.signedUrl ?? '';
  // Training: whole-shelf photos only (no single-product shots), flat names.
  const rows = training
    ? (data ?? []).filter((m) => !/\/product-[^/]+$/.test(m.path))
    : (data ?? []);
  const files = await Promise.all(
    rows.map(async (m) => {
      // Fixed assets: one folder per inventory number; otherwise per shelf.
      const folder = (
        m.asset_checks?.inv_no ||
        shelfName(m.stocktakes?.branch, m.locations?.code) ||
        'თარო'
      ).replace(/[\\/:*?"<>|]/g, '_');
      const n = (counters.get(folder) ?? 0) + 1;
      counters.set(folder, n);
      const ext = m.path.split('.').pop() ?? (m.kind === 'video' ? 'mp4' : 'jpg');
      const name = training
        ? `${folder}_${String(n).padStart(2, '0')}`
        : `${folder}/${folder}_${String(n).padStart(2, '0')}`;
      const out = [{ name: `${name}.${ext}`, url: await sign(m.path) }];
      if (training) return out;
      // A video's captioned poster frame goes next to it.
      if (m.poster_path) out.push({ name: `${name}_გარეკანი.jpg`, url: await sign(m.poster_path) });
      return out;
    }),
  );
  return files.flat();
}

/** Owners/admins close a stocktake (no more counting) or reopen it. */
export async function setStocktakeStatus(
  stocktakeId: string,
  status: 'open' | 'closed',
): Promise<void> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return;
  const supabase = await createClient();
  // A stocktake of a closed count cycle stays closed: its result is frozen.
  if (status === 'open') {
    const { data: st } = await supabase
      .from('stocktakes')
      .select('cycle_id, count_cycles (closed_at)')
      .eq('id', stocktakeId)
      .maybeSingle<{
        cycle_id: string | null;
        count_cycles: { closed_at: string | null } | null;
      }>();
    if (st?.count_cycles?.closed_at) return;
  } else {
    // A page opened earlier may still show the button: the order holds here too.
    const { data: st } = await supabase
      .from('stocktakes')
      .select('form_kind, cycle_id')
      .eq('id', stocktakeId)
      .maybeSingle<{ form_kind: string | null; cycle_id: string | null }>();
    if (
      st?.form_kind &&
      st.cycle_id &&
      closeFirst(await stocktakeFamily(supabase, stocktakeId), stocktakeId)
    ) {
      revalidatePath(`/manage/${stocktakeId}`);
      return;
    }
  }
  await supabase
    .from('stocktakes')
    .update({ status, closed_at: status === 'closed' ? new Date().toISOString() : null })
    .eq('id', stocktakeId);
  revalidatePath(`/manage/${stocktakeId}`);
  revalidatePath('/manage');
  revalidatePath('/manage/stocktakes');
  // Closed: straight back to the list.
  if (status === 'closed') redirect('/manage/stocktakes');
}

/** Archive (hide everywhere, keep all data) or bring back from the archive. */
export async function setStocktakeArchived(stocktakeId: string, archived: boolean): Promise<void> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return;
  const supabase = await createClient();
  await supabase
    .from('stocktakes')
    .update({
      archived_at: archived ? new Date().toISOString() : null,
      ...(archived ? { status: 'closed', closed_at: new Date().toISOString() } : {}),
    })
    .eq('id', stocktakeId);
  revalidatePath(`/manage/${stocktakeId}`);
  revalidatePath('/manage');
  revalidatePath('/manage/stocktakes');
  revalidatePath('/count');
  // Archived: straight back to the list.
  if (archived) redirect('/manage/stocktakes');
}

/** The manager picks who counts in this stocktake. Nobody ticked = whole team. */
export async function setStocktakeMembers(
  stocktakeId: string,
  memberIds: string[],
): Promise<{ error?: string }> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return { error: 'მხოლოდ მენეჯერს შეუძლია.' };
  const ids = memberIds.filter((v) => /^[0-9a-f-]{36}$/.test(v));
  const supabase = await createClient();
  const { error: delError } = await supabase
    .from('stocktake_members')
    .delete()
    .eq('stocktake_id', stocktakeId);
  if (delError) return { error: delError.message };
  if (ids.length) {
    const { error } = await supabase.from('stocktake_members').insert(
      ids.map((user_id) => ({
        stocktake_id: stocktakeId,
        user_id,
        company_id: session.company.id,
      })),
    );
    if (error) return { error: error.message };
  }
  revalidatePath(`/manage/${stocktakeId}`);
  revalidatePath('/count');
  revalidatePath('/stock');
  return {};
}

/** Product groups (categories) of the company, for the new-product form. */
export async function productGroups(): Promise<string[]> {
  await requireSession();
  const supabase = await createClient();
  const { data } = await supabase.from('categories').select('name').order('name').limit(500);
  return [...new Set((data ?? []).map((c) => c.name as string))];
}

/** What has been counted on this shelf so far, per product (for "already scanned"). */
export async function shelfCounts(
  stocktakeId: string,
  locationId: string,
): Promise<Record<string, number>> {
  const session = await requireSession();
  const supabase = await createClient();
  const second = await secondOpen(supabase, stocktakeId, locationId, session.userId);
  let q = supabase
    .from(second ? 'stocktake_second_entries' : 'stocktake_entries')
    .select('product_id, quantity')
    .eq('stocktake_id', stocktakeId)
    .eq('location_id', locationId)
    .not('product_id', 'is', null);
  if (second) q = q.eq('counter_id', session.userId);
  const { data } = await q.limit(5000);
  const out: Record<string, number> = {};
  for (const r of data ?? [])
    out[r.product_id as string] = (out[r.product_id as string] ?? 0) + Number(r.quantity);
  return out;
}

export type SameMaker = ProductHit & { book: number; counted: number };

/**
 * An unknown code: products of the same maker (same GS1 company prefix, the
 * first 7–9 digits) that are on this stocktake's book — not yet counted first,
 * numerically closest next. Usually the product is among them.
 */
export async function sameMakerProducts(stocktakeId: string, code: string): Promise<SameMaker[]> {
  const session = await requireSession();
  const digits = code.trim();
  if (!/^\d{8,14}$/.test(digits)) return [];
  const supabase = await createClient();
  const cols = 'id, sku, barcode, name, variant, unit';
  let prods: ProductHit[] = [];
  for (const len of [9, 8, 7]) {
    const { data } = await supabase
      .from('products')
      .select(cols)
      .eq('company_id', session.company.id)
      .eq('active', true)
      .like('barcode', `${digits.slice(0, len)}%`)
      .neq('barcode', digits)
      .limit(300);
    prods = (data ?? []) as ProductHit[];
    if (prods.length >= 3) break;
  }
  if (!prods.length) return [];
  const ids = prods.map((p) => p.id);
  const [{ data: book }, { data: ent }] = await Promise.all([
    supabase
      .from('stocktake_book')
      .select('product_id, book_qty')
      .eq('stocktake_id', stocktakeId)
      .in('product_id', ids),
    supabase
      .from('stocktake_entries')
      .select('product_id, quantity')
      .eq('stocktake_id', stocktakeId)
      .in('product_id', ids),
  ]);
  const bq = new Map<string, number>();
  for (const b of book ?? [])
    bq.set(b.product_id as string, (bq.get(b.product_id as string) ?? 0) + Number(b.book_qty));
  const cq = new Map<string, number>();
  for (const e of ent ?? [])
    cq.set(e.product_id as string, (cq.get(e.product_id as string) ?? 0) + Number(e.quantity));
  const target = Number(digits.slice(0, 12));
  const far = (p: ProductHit) => Math.abs(Number((p.barcode ?? '').slice(0, 12)) - target);
  return prods
    .filter((p) => bq.has(p.id))
    .map((p) => ({ ...p, book: bq.get(p.id) ?? 0, counted: cq.get(p.id) ?? 0 }))
    .sort((a, b) => Number(a.counted >= a.book) - Number(b.counted >= b.book) || far(a) - far(b))
    .slice(0, 6);
}

/** "This code is that product": the scanned code becomes one of its barcodes. */
export async function linkBarcode(productId: string, code: string): Promise<FormState> {
  const session = await requireSession();
  if (!session.canWrite) return { error: 'შენს როლს დათვლა არ შეუძლია.' };
  const barcode = code.trim();
  if (barcode.length < 3) return { error: 'კოდი ძალიან მოკლეა.' };
  const supabase = await createClient();
  const { data: owner } = await supabase
    .from('products')
    .select('id, name')
    .eq('company_id', session.company.id)
    .eq('active', true)
    .or(
      barcodeVariants(barcode.replace(/[,()%]/g, ''))
        .map((v) => `barcode.eq.${v}`)
        .join(','),
    )
    .limit(1)
    .maybeSingle<{ id: string; name: string }>();
  if (owner && owner.id !== productId)
    return { error: `ეს კოდი უკვე „${owner.name}“-ის ბარკოდია.` };
  if (owner) return { notice: 'ok' };
  const { error } = await supabase
    .from('product_barcodes')
    .insert({ company_id: session.company.id, product_id: productId, barcode });
  if (error && !/duplicate|unique/i.test(error.message)) return { error: error.message };
  if (error) {
    const [other] = await altBarcodeProducts(supabase, session.company.id, barcode);
    if (other && other !== productId) return { error: 'ეს კოდი უკვე სხვა პროდუქტს აქვს მიბმული.' };
  }
  return { notice: 'ok' };
}

/** Shelves each product is booked on (codes only), for "this item belongs on another shelf". */
export async function bookShelves(
  stocktakeId: string,
): Promise<{ product_id: string; location_id: string; code: string; shelf_done: boolean }[]> {
  await requireSession();
  const supabase = await createClient();
  type Row = { product_id: string; location_id: string; code: string; shelf_done: boolean };
  // The server hands out at most 1 000 rows per call: a big book is read in pages.
  const out: Row[] = [];
  for (let from = 0; from < 100000; from += 1000) {
    const { data } = await supabase
      .rpc('book_shelves', { p_stocktake: stocktakeId })
      .range(from, from + 999);
    out.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** All shelf codes of the company (a shelf QR read as a product is ignored). */
export async function shelfCodeList(): Promise<string[]> {
  await requireSession();
  const supabase = await createClient();
  const out: string[] = [];
  for (let from = 0; from < 50000; from += 1000) {
    const { data } = await supabase
      .from('locations')
      .select('code')
      .eq('kind', 'shelf')
      .order('code')
      .range(from, from + 999);
    out.push(...(data ?? []).map((l) => l.code as string));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/**
 * The balance for the counter of this shelf — empty while it is hidden (the
 * stocktake's switch or the employee's own). `whole`: the balance has no shelf
 * for the product, the figure is the whole warehouse's.
 */
export async function shelfBook(
  stocktakeId: string,
  locationId: string,
): Promise<{ shelf: Record<string, number>; whole: Record<string, number> }> {
  const none = { shelf: {}, whole: {} };
  const session = await requireSession();
  const supabase = await createClient();
  // A second count is blind: no book.
  if (await secondOpen(supabase, stocktakeId, locationId, session.userId)) return none;
  const { data } = await supabase.rpc('count_book', {
    p_stocktake: stocktakeId,
    p_location: locationId,
  });
  return { ...none, ...(data as Partial<typeof none> | null) };
}

/**
 * The counter corrects a product already counted on this shelf: its total
 * here becomes `qty` (the counter's own lines are replaced by one line).
 * Not possible once the shelf is closed.
 */
export async function setShelfQty(
  stocktakeId: string,
  locationId: string,
  productId: string,
  qty: number,
): Promise<FormState> {
  const session = await requireSession();
  if (!session.canWrite) return { error: 'შენს როლს დათვლა არ შეუძლია.' };
  if (!Number.isFinite(qty) || qty < 0) return { error: 'რაოდენობა არასწორია.' };
  const supabase = await createClient();
  // Second count: only my own lines in my own table.
  if (await secondOpen(supabase, stocktakeId, locationId, session.userId)) {
    const { error: dErr } = await supabase
      .from('stocktake_second_entries')
      .delete()
      .eq('stocktake_id', stocktakeId)
      .eq('location_id', locationId)
      .eq('product_id', productId)
      .eq('counter_id', session.userId);
    if (dErr) return { error: dErr.message };
    if (qty > 0) {
      const { error } = await supabase.from('stocktake_second_entries').insert({
        company_id: session.company.id,
        stocktake_id: stocktakeId,
        location_id: locationId,
        product_id: productId,
        quantity: qty,
        counter_id: session.userId,
      });
      if (error) return { error: error.message };
    }
    return { notice: 'ჩასწორდა' };
  }
  const { data: zone } = await supabase
    .from('stocktake_zones')
    .select('status')
    .eq('stocktake_id', stocktakeId)
    .eq('location_id', locationId)
    .maybeSingle<{ status: string }>();
  if (zone?.status === 'done') return { error: 'თარო დახურულია — ჩასწორება აღარ შეიძლება.' };

  const { data: rows } = await supabase
    .from('stocktake_entries')
    .select('id, quantity, counter_id')
    .eq('stocktake_id', stocktakeId)
    .eq('location_id', locationId)
    .eq('product_id', productId);
  const mine = (rows ?? []).filter((r) => r.counter_id === session.userId);
  const others = (rows ?? [])
    .filter((r) => r.counter_id !== session.userId)
    .reduce((t, r) => t + Number(r.quantity), 0);
  if (qty < others) return { error: `სხვა აღწერის თანამშრომელს აქ უკვე ჩაწერილი აქვს ${others}.` };
  if (mine.length) {
    const { error } = await supabase
      .from('stocktake_entries')
      .delete()
      .in(
        'id',
        mine.map((r) => r.id),
      );
    if (error) return { error: error.message };
  }
  if (qty - others > 0) {
    const { error } = await supabase.from('stocktake_entries').insert({
      company_id: session.company.id,
      stocktake_id: stocktakeId,
      location_id: locationId,
      product_id: productId,
      quantity: qty - others,
      counter_id: session.userId,
    });
    if (error) return { error: error.message };
  }
  return { notice: 'ჩასწორდა' };
}

/** A product that came in with only a code gets its name from the counter. */
export async function nameProduct(productId: string, name: string): Promise<FormState> {
  await requireSession();
  const n = name.trim();
  if (!n) return { error: 'ჩაწერე დასახელება.' };
  // Counters cannot edit products; the database names only a code-only product.
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('name_product', {
    p_product: productId,
    p_name: n,
  });
  if (error) return { error: error.message };
  return data ? { notice: data as string } : { error: 'პროდუქტი ვერ მოიძებნა.' };
}

/** Manager: counters see (or do not see) the book quantity of the shelf. */
export async function setShowBook(stocktakeId: string, show: boolean): Promise<boolean> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return false;
  const supabase = await createClient();
  // One switch for the warehouse's count: the first count and its missed and
  // re-check forms together (0104; Giorgi, 24.12).
  const { data: st } = await supabase
    .from('stocktakes')
    .select('cycle_id, kind')
    .eq('id', stocktakeId)
    .maybeSingle<{ cycle_id: string | null; kind: string }>();
  if (!st) return false;
  const change = supabase.from('stocktakes').update({ show_book: show });
  const { error } = await (st.cycle_id
    ? change.eq('cycle_id', st.cycle_id).eq('kind', st.kind)
    : change.eq('id', stocktakeId));
  // The page is not made again for one switch: see book-switch.tsx.
  return !error;
}

/** The stocktake's count date (printed on the act), changed by a manager. */
export async function setCountDate(stocktakeId: string, formData: FormData): Promise<void> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return;
  const date = String(formData.get('count_date') ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const supabase = await createClient();
  await supabase.from('stocktakes').update({ count_date: date }).eq('id', stocktakeId);
  revalidatePath(`/manage/${stocktakeId}`);
}

/** The counter's "I'm done with this stocktake" (or back to counting). */
export async function setMyCountFinished(stocktakeId: string, finished: boolean): Promise<void> {
  await requireSession();
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_my_count_finished', {
    p_stocktake: stocktakeId,
    p_finished: finished,
  });
  if (error) throw new Error(error.message);
  revalidatePath(`/count/${stocktakeId}`);
  revalidatePath(`/manage/${stocktakeId}`);
}

export type MediaItem = {
  url: string;
  kind: 'photo' | 'video';
  poster: string | null;
  caption: string | null;
};

/** A shelf's own photos/videos (not single-line product photos), for the viewer. */
export async function shelfMedia(stocktakeId: string, locationId: string): Promise<MediaItem[]> {
  await requireSession();
  const supabase = await createClient();
  const { data } = await supabase
    .from('stocktake_media')
    .select('path, kind, poster_path, caption')
    .eq('stocktake_id', stocktakeId)
    .eq('location_id', locationId)
    .order('created_at')
    .returns<
      { path: string; kind: string; poster_path: string | null; caption: string | null }[]
    >();
  const rows = (data ?? []).filter((m) => !/\/product-[^/]+$/.test(m.path));
  const paths = rows.flatMap((m) => [m.path, ...(m.poster_path ? [m.poster_path] : [])]);
  if (!paths.length) return [];
  const { data: signed } = await supabase.storage
    .from('stocktake-media')
    .createSignedUrls(paths, 60 * 60);
  const url = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  return rows.map((m) => ({
    url: url.get(m.path) ?? '',
    kind: m.kind === 'video' ? 'video' : 'photo',
    poster: m.poster_path ? (url.get(m.poster_path) ?? null) : null,
    caption: m.caption,
  }));
}

/** Where else this product is counted: another shelf here, or another stocktake of the warehouse. */
export async function countedElsewhere(
  stocktakeId: string,
  locationId: string,
  productId: string,
): Promise<{ number: string; shelf: string; qty: number }[]> {
  await requireSession();
  const supabase = await createClient();
  const { data } = await supabase.rpc('counted_elsewhere', {
    p_stocktake: stocktakeId,
    p_location: locationId,
    p_product: productId,
  });
  return ((data ?? []) as { number: string; shelf: string; qty: number }[]).map((r) => ({
    ...r,
    qty: Number(r.qty),
  }));
}

/**
 * Products whose unit of measure is a bare number: a price column read as the
 * unit by mistake (the 17.11 template, "ერთეულის ფასი"). They go back to "ცალი".
 */
export async function repairNumericUnits(): Promise<FormState> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return { error: 'მხოლოდ მენეჯერს შეუძლია.' };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('products')
    .update({ unit: 'ცალი' })
    .eq('company_id', session.company.id)
    .filter('unit', 'match', '^[0-9]+([.,][0-9]+)?$')
    .select('id');
  if (error) return { error: error.message };
  revalidatePath('/count', 'layout');
  return { notice: `✓ გასწორდა ${data?.length ?? 0} პროდუქტის ერთეული („ცალი“).` };
}

/**
 * The balance's shelves were wrong (e.g. the whole file on one shelf, or a
 * column read as the shelf by mistake): the balance is kept, its shelves are
 * dropped, so it is compared product by product over the whole warehouse.
 */
export async function dropBookShelves(stocktakeId: string): Promise<FormState> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return { error: 'მხოლოდ მენეჯერს შეუძლია.' };
  const supabase = await createClient();
  const { data: st } = await supabase
    .from('stocktakes')
    .select('status')
    .eq('id', stocktakeId)
    .eq('company_id', session.company.id)
    .maybeSingle<{ status: string }>();
  if (!st) return { error: 'ინვენტარიზაცია ვერ მოიძებნა.' };
  if (st.status !== 'open') return { error: 'დახურულ ინვენტარიზაციაში ნაშთი არ იცვლება.' };
  // A product on several shelves becomes one line (one per expiry batch):
  // read all, merge, then replace — an update would hit the unique line key.
  type L = {
    company_id: string;
    product_id: string;
    book_qty: number;
    unit_cost: number | null;
    expiry_date: string | null;
  };
  const all: L[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('stocktake_book')
      .select('company_id, product_id, book_qty, unit_cost, expiry_date')
      .eq('stocktake_id', stocktakeId)
      .range(from, from + 999)
      .returns<L[]>();
    if (error) return { error: error.message };
    all.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const merged = new Map<string, L>();
  for (const l of all) {
    const k = `${l.product_id}|${l.expiry_date ?? ''}`;
    const m = merged.get(k);
    if (m) {
      m.book_qty = Number(m.book_qty) + Number(l.book_qty);
      m.unit_cost = m.unit_cost ?? l.unit_cost;
    } else merged.set(k, { ...l, book_qty: Number(l.book_qty) });
  }
  const rows = [...merged.values()].map((l) => ({
    ...l,
    stocktake_id: stocktakeId,
    location_id: null,
  }));
  // The balance with its shelves is kept as a version (it can come back).
  const { error: logError } = await supabase.rpc('log_book', { p_stocktake: stocktakeId });
  if (logError) return { error: logError.message };
  const { error: delError } = await supabase
    .from('stocktake_book')
    .delete()
    .eq('stocktake_id', stocktakeId);
  if (delError) return { error: delError.message };
  for (let i = 0; i < rows.length; i += 1000) {
    const { error } = await supabase.from('stocktake_book').insert(rows.slice(i, i + 1000));
    if (error)
      return {
        error: `ჩაიწერა ${i} ხაზი ${rows.length}-დან (${error.message}) — ატვირთე ფაილი თავიდან, თაროს სვეტის გარეშე.`,
      };
  }
  await supabase.rpc('new_book_version', {
    p_stocktake: stocktakeId,
    p_file: null,
    p_note: 'თაროები მოხსნილია',
  });
  revalidatePath(`/count/${stocktakeId}`, 'layout');
  revalidatePath(`/manage/${stocktakeId}`);
  revalidatePath('/manage/stocktakes');
  return {
    notice: `✓ ${all.length} ხაზს თარო მოეხსნა — ნაშთი ახლა პროდუქტებით, მთელ საწყობზე შედარდება.`,
  };
}

/**
 * "Add / fix on this shelf": the closed shelf opens again for counting — for
 * its own counter or a manager — so a product left out can be added.
 */
export async function reopenShelf(
  stocktakeId: string,
  locationId: string,
  back?: string,
  /** A difference tapped on the shelf page: open this product (code) for correction. */
  edit?: string,
): Promise<FormState> {
  const session = await requireSession();
  const supabase = await createClient();
  const { data: zone } = await supabase
    .from('stocktake_zones')
    .select('id, counter_id, status, locations (code)')
    .eq('stocktake_id', stocktakeId)
    .eq('location_id', locationId)
    .maybeSingle<{
      id: string;
      counter_id: string | null;
      status: string;
      locations: { code: string } | null;
    }>();
  if (!zone) return { error: 'თარო ვერ მოიძებნა.' };
  if (zone.counter_id !== session.userId && !isManager(session.profile.role))
    return { error: 'ეს თარო სხვამ დათვალა — გახსნა მხოლოდ მენეჯერს შეუძლია.' };
  const { data: st } = await supabase
    .from('stocktakes')
    .select('status, kind')
    .eq('id', stocktakeId)
    .maybeSingle<{ status: string; kind: string }>();
  if (st?.status !== 'open') return { error: 'ინვენტარიზაცია დახურულია.' };
  if ((await stageState(supabase, stocktakeId)).locked) return { error: LOCKED_NOTE };
  // The differences are readable only while the shelf is closed: carry them
  // to the open shelf, where only they are listed for correction (16.12).
  let fix = '';
  if (zone.status === 'done' && !back) {
    const { data: d } = await supabase.rpc('shelf_differences_v2', {
      p_stocktake: stocktakeId,
      p_location: locationId,
    });
    fix = ((d ?? []) as { code: string; diff: number }[])
      .filter((r) => r.code && Number(r.diff) !== 0)
      .slice(0, 40)
      .map((r) => `${r.code}:${Math.round(Number(r.diff) * 1000) / 1000}`)
      .join(',');
  }
  if (zone.status === 'done') {
    const { error } = await supabase
      .from('stocktake_zones')
      .update({ status: 'counting', done_at: null })
      .eq('id', zone.id);
    if (error)
      return error.code === '23505'
        ? openShelfInWay(supabase, stocktakeId, zone.counter_id)
        : { error: error.message };
  }
  revalidatePath(`/count/${stocktakeId}`);
  // A manager sends the shelf back to the counter and stays on their own page.
  if (back?.startsWith('/manage/')) {
    revalidatePath(back);
    redirect(back, RedirectType.replace);
  }
  const q = new URLSearchParams();
  if (fix) q.set('fix', fix);
  if (edit) q.set('edit', edit);
  redirect(`/count/${stocktakeId}/${locationId}${q.size ? `?${q}` : ''}`, RedirectType.replace);
}

/** A photo for a recount row: where to look, and the product's place on it. */
export type RecountPhoto = {
  url: string;
  /** The product's frame on the photo, as fractions (0–1); none when unmarked. */
  box: { x0: number; y0: number; x1: number; y1: number } | null;
  source: 'shelf' | 'product';
};

/**
 * The picture shown beside a product to recount (Giorgi, 25.11): the last AI
 * check's photo of THIS shelf with the product framed where it was seen; if
 * the shelf has no such photo, the product's own picture. Read through the
 * user's own session, so row-level security keeps every company to its own.
 */
export async function recountPhoto(
  stocktakeId: string,
  locationId: string,
  productId: string,
): Promise<RecountPhoto | null> {
  await requireSession();
  const supabase = await createClient();
  const { data: ai } = await supabase
    .from('shelf_ai_checks')
    .select('result')
    .eq('stocktake_id', stocktakeId)
    .eq('location_id', locationId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{
      result: {
        paths?: (string | null)[];
        items?: {
          product_id?: string;
          boxes?: { image: number; x0: number; y0: number; x1: number; y1: number }[];
        }[];
      };
    }>();
  const paths = ai?.result?.paths ?? [];
  if (paths.length) {
    const item = (ai?.result?.items ?? []).find((i) => i.product_id === productId);
    // The largest frame of the product is the clearest view of it.
    const box = [...(item?.boxes ?? [])]
      .filter((b) => paths[b.image])
      .sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))[0];
    // Only a photo where the AI framed THIS product: a general shelf photo
    // showed another product and misled (25.11).
    const path = box ? paths[box.image] : null;
    if (path) {
      const { data } = await supabase.storage
        .from('stocktake-media')
        .createSignedUrl(path, 60 * 30);
      if (data?.signedUrl)
        return {
          url: data.signedUrl,
          box: box ? { x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1 } : null,
          source: 'shelf',
        };
    }
  }
  const own = await productPhoto(productId).catch(() => null);
  return own ? { url: own, box: null, source: 'product' } : null;
}

export type ShelfCandidate = ProductHit & { why: 'book' | 'before' };

/**
 * An unknown code on a shelf: products that should be on THIS shelf and are
 * not counted here yet (Giorgi, 25.11 — "use the previous count's order").
 * First the ones this shelf's book holds; then the ones counted on a shelf
 * with the same code at this branch in earlier counts, in that count's order
 * starting after the product saved here last, since shelves are counted in
 * much the same order every time. Read through the user's session (RLS).
 */
export async function shelfCandidates(
  stocktakeId: string,
  locationId: string,
): Promise<ShelfCandidate[]> {
  const session = await requireSession();
  const supabase = await createClient();
  const cols = 'id, sku, barcode, name, variant, unit';
  const [{ data: here }, { data: st }, { data: loc }] = await Promise.all([
    supabase
      .from('stocktake_entries')
      .select('product_id, created_at')
      .eq('stocktake_id', stocktakeId)
      .eq('location_id', locationId)
      .order('created_at'),
    supabase
      .from('stocktakes')
      .select('branch')
      .eq('id', stocktakeId)
      .maybeSingle<{ branch: string | null }>(),
    supabase.from('locations').select('code').eq('id', locationId).maybeSingle<{ code: string }>(),
  ]);
  const counted = new Set((here ?? []).map((e) => e.product_id as string).filter(Boolean));
  const last = (here ?? []).at(-1)?.product_id as string | undefined;
  const order: { id: string; why: 'book' | 'before' }[] = [];
  const seen = new Set<string>();
  const add = (id: string, why: 'book' | 'before') => {
    if (!id || counted.has(id) || seen.has(id)) return;
    seen.add(id);
    order.push({ id, why });
  };

  // 1. This shelf's book, not counted here yet.
  const { data: book } = await supabase
    .from('stocktake_book')
    .select('product_id')
    .eq('stocktake_id', stocktakeId)
    .eq('location_id', locationId)
    .limit(200);
  for (const b of book ?? []) add(b.product_id as string, 'book');

  // 2. Earlier counts at this branch, on a shelf with the same code.
  if (loc?.code && st?.branch) {
    const [{ data: prev }, { data: locs }] = await Promise.all([
      supabase
        .from('stocktakes')
        .select('id')
        .eq('company_id', session.company.id)
        .eq('branch', st.branch)
        .neq('id', stocktakeId)
        .order('created_at', { ascending: false })
        .limit(3),
      supabase
        .from('locations')
        .select('id')
        .eq('company_id', session.company.id)
        .eq('code', loc.code),
    ]);
    const prevIds = (prev ?? []).map((p) => p.id as string);
    const locIds = (locs ?? []).map((l) => l.id as string);
    if (prevIds.length && locIds.length) {
      const { data: earlier } = await supabase
        .from('stocktake_entries')
        .select('product_id, stocktake_id, created_at')
        .in('stocktake_id', prevIds)
        .in('location_id', locIds)
        .not('product_id', 'is', null)
        .order('created_at')
        .limit(400);
      // The latest earlier count of this shelf, in the order it was counted.
      const latest = prevIds.find((id) => (earlier ?? []).some((e) => e.stocktake_id === id));
      const seq = (earlier ?? [])
        .filter((e) => e.stocktake_id === latest)
        .map((e) => e.product_id as string);
      const at = last ? seq.indexOf(last) : -1;
      const rotated = at >= 0 ? [...seq.slice(at + 1), ...seq.slice(0, at + 1)] : seq;
      for (const id of rotated) add(id, 'before');
    }
  }
  const pick = order.slice(0, 8);
  if (!pick.length) return [];
  const { data: prods } = await supabase
    .from('products')
    .select(cols)
    .in(
      'id',
      pick.map((p) => p.id),
    )
    .eq('active', true);
  const byId = new Map(((prods ?? []) as ProductHit[]).map((p) => [p.id, p]));
  return pick.flatMap((p) => {
    const prod = byId.get(p.id);
    return prod ? [{ ...prod, why: p.why }] : [];
  });
}

/**
 * "This balance is wrong" (another warehouse, a wrong file): the version is
 * marked cancelled and left out of missed / re-check everywhere; if it was
 * the balance in use, the previous version comes back. Counts stay.
 */
export async function cancelBookVersion(
  stocktakeId: string,
  versionId: string,
): Promise<FormState> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return { error: 'მხოლოდ მენეჯერს შეუძლია.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('cancel_book_version', { p_version: versionId });
  if (error)
    return {
      error: error.message.includes('closed')
        ? 'დახურულ ინვენტარიზაციაში ნაშთი არ იცვლება.'
        : error.message,
    };
  revalidatePath(`/count/${stocktakeId}`, 'layout');
  revalidatePath(`/manage/${stocktakeId}`);
  revalidatePath('/manage/stocktakes');
  return {
    notice:
      data === 'none'
        ? '✓ ნაშთი გაუქმდა. წინა ნაშთი არ იყო — ახლა სწორი ფაილი ატვირთე.'
        : '✓ ნაშთი გაუქმდა და წინა ნაშთი დაბრუნდა. დათვლილი არ შეცვლილა.',
  };
}

/**
 * Before a new balance goes in: how many of its products the warehouse
 * already knows (the balance in use and what was counted). Few in common =
 * probably another warehouse's file. Codes are matched as written in the file.
 */
export async function bookOverlap(
  stocktakeId: string,
  codes: string[],
): Promise<{ known: number; common: number }> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return { known: 0, common: 0 };
  const supabase = await createClient();
  const ids = new Set<string>();
  for (const table of ['stocktake_book', 'stocktake_entries'] as const) {
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase
        .from(table)
        .select('product_id')
        .eq('stocktake_id', stocktakeId)
        .not('product_id', 'is', null)
        .range(from, from + 999)
        .returns<{ product_id: string }[]>();
      for (const r of data ?? []) ids.add(r.product_id);
      if (!data || data.length < 1000) break;
    }
  }
  if (!ids.size) return { known: 0, common: 0 };
  const mine = new Set<string>();
  const list = [...ids];
  for (let i = 0; i < list.length; i += 300) {
    const { data } = await supabase
      .from('products')
      .select('sku, barcode')
      .eq('company_id', session.company.id)
      .in('id', list.slice(i, i + 300))
      .returns<{ sku: string; barcode: string | null }[]>();
    for (const p of data ?? []) {
      mine.add(p.sku.trim().toLowerCase());
      if (p.barcode) for (const b of barcodeVariants(p.barcode)) mine.add(b.toLowerCase());
    }
  }
  const sample = [...new Set(codes.map((c) => c.trim().toLowerCase()).filter(Boolean))];
  const common = sample.filter(
    (c) => mine.has(c) || barcodeVariants(c).some((b) => mine.has(b.toLowerCase())),
  ).length;
  return { known: ids.size, common };
}
