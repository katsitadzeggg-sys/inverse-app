'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { analyzeShelfImages, VISION_MODEL, type ShelfImage } from '@/lib/verification/analyze';
import { mergedQuantity } from '@/lib/verification/merge';
import { catalogueParts, joinParts } from '@/lib/verification/parts';
import { inTurns } from '@/lib/pool-stats';
import type { CatalogueEntry } from '@/lib/verification/prompt';
import type { Box, ShelfAnalysis } from '@/lib/verification/schema';
import { grade } from '@/lib/verification/grade';
import { identifyProduct, IDENTIFY_MODEL, type Candidate } from '@/lib/verification/identify';
import { aiUnavailable } from '@/lib/ai-error';
import { overQuota } from '@/lib/ai-quota';
import { logAiUsage } from '@/lib/ai-usage';
import { readAssetPhoto } from '@/lib/verification/read-asset';
import { countUnits } from '@/lib/verification/count-photo';
import { countableUnit, photoAdvice, type PhotoAdvice } from '@/lib/photo-advice';
import { findProducts, type ProductHit } from './actions';

export type AiItem = {
  /** The product, when the photos matched one of the shelf's (for the lists). */
  product_id?: string;
  name: string;
  code: string;
  counted: number | null;
  detected: number;
  confidence: number;
  status: 'match' | 'partial' | 'mismatch' | 'unknown';
  needsBarcode: boolean;
  notes: string;
  /** Where the photos show it; `image` indexes AiResult.paths (from 0). */
  boxes?: Box[];
};
/** What a counter is told after the automatic check: recount these. */
export type AiWarning = { name: string; counted: number; detected: number };

export type AiResult = {
  summary: string;
  quality: 'good' | 'fair' | 'poor';
  items: AiItem[];
  /** Storage path of each image sent, in order; null for a video frame cut in the browser. */
  paths?: (string | null)[];
};

const MAX_PHOTOS = 12;
const NO_KEY = 'ANTHROPIC_API_KEY is not set';
const isManager = (role: string) => role === 'owner' || role === 'admin';

/** The model's boxes, kept to real images and sane rectangles; image index from 0. */
function cleanBoxes(boxes: Box[] | undefined, images: number): Box[] {
  const out: Box[] = [];
  for (const b of boxes ?? []) {
    const image = b.image - 1;
    const [x0, x1] = [Math.min(b.x0, b.x1), Math.max(b.x0, b.x1)];
    const [y0, y1] = [Math.min(b.y0, b.y1), Math.max(b.y0, b.y1)];
    if (image < 0 || image >= images || x1 - x0 < 0.005 || y1 - y0 < 0.005) continue;
    out.push({ image, x0, y0, x1, y1 });
  }
  return out.slice(0, 60);
}

/**
 * Checks a closed shelf by its photos and video frames: a vision model counts
 * what it can see of each product counted there, and every product whose
 * visible count differs from the entered one is flagged for a manager.
 */
export async function aiCheckShelf(
  stocktakeId: string,
  locationId: string,
  frames: string[],
  auto = false,
): Promise<{
  error?: string;
  warnings?: AiWarning[];
  result?: AiResult;
  /** Signed URLs of the stored video frames, to draw the boxes right away. */
  frameUrls?: Record<string, string>;
}> {
  const session = await requireSession();
  const manager = isManager(session.profile.role);
  if (!process.env.ANTHROPIC_API_KEY) return { error: aiUnavailable('check', NO_KEY, manager) };
  const supabase = await createClient();
  const over = await overQuota(supabase, manager);
  if (over) return { error: over };
  // A counter checks only a shelf they counted (by hand, or on its own when
  // the company has the switch on). They never see the balance: the book is
  // not readable for them, so only what they counted is compared.
  if (!manager) {
    if (auto && !session.company.ai_shelf_check)
      return { error: 'ავტომატური შემოწმება გამორთულია.' };
    const { data: z } = await supabase
      .from('stocktake_zones')
      .select('counter_id, status')
      .eq('stocktake_id', stocktakeId)
      .eq('location_id', locationId)
      .maybeSingle<{ counter_id: string | null; status: string }>();
    if (!z || z.counter_id !== session.userId) return { error: 'ეს თარო შენ არ დაგითვლია.' };
  }

  const [{ data: location }, { data: entries }, { data: book }, { data: media }] =
    await Promise.all([
      supabase.from('locations').select('code, name').eq('id', locationId).maybeSingle(),
      supabase
        .from('stocktake_entries')
        .select('product_id, quantity')
        .eq('stocktake_id', stocktakeId)
        .eq('location_id', locationId)
        .not('product_id', 'is', null),
      supabase
        .from('stocktake_book')
        .select('product_id')
        .eq('stocktake_id', stocktakeId)
        .eq('location_id', locationId),
      supabase
        .from('stocktake_media')
        .select('path, kind, poster_path')
        .eq('stocktake_id', stocktakeId)
        .eq('location_id', locationId)
        .order('created_at'),
    ]);
  if (!location) return { error: 'თარო ვერ ვიპოვე.' };

  const counted = new Map<string, number>();
  for (const e of entries ?? [])
    counted.set(
      e.product_id as string,
      (counted.get(e.product_id as string) ?? 0) + Number(e.quantity),
    );
  for (const b of book ?? [])
    if (!counted.has(b.product_id as string)) counted.set(b.product_id as string, 0);
  if (!counted.size) return { error: 'ამ თაროზე შესამოწმებელი პროდუქტი არ არის.' };

  const { data: prods } = await supabase
    .from('products')
    .select('id, sku, name, brand, variant, barcode, visual_notes, unit')
    .in('id', [...counted.keys()]);
  const catalogue: CatalogueEntry[] = (prods ?? []).map((p) => ({
    sku: p.barcode || p.sku,
    name: p.name,
    brand: p.brand,
    variant: p.variant,
    barcode: null,
    visual_notes: p.visual_notes,
    unit: p.unit || 'ცალი',
    expected_quantity: counted.get(p.id) ?? 0,
  }));
  const byCode = new Map((prods ?? []).map((p) => [p.barcode || p.sku, p]));

  // The shelf's own photos (not photos of single new products) + video frames.
  const images: ShelfImage[] = [];
  const sentPaths: (string | null)[] = [];
  // A video's poster frame always goes in; more frames come from the browser
  // when it can decode the video.
  const paths = (media ?? [])
    .filter((x) => !/\/product-[^/]+$/.test(x.path))
    .map((x) => (x.kind === 'video' ? x.poster_path : x.path))
    .filter((x): x is string => !!x)
    .slice(0, MAX_PHOTOS);
  for (const path of paths) {
    const { data } = await supabase.storage.from('stocktake-media').download(path);
    if (!data) continue;
    const type = data.type === 'image/png' || data.type === 'image/webp' ? data.type : 'image/jpeg';
    images.push({ data: Buffer.from(await data.arrayBuffer()), mediaType: type });
    sentPaths.push(path);
  }
  // Video frames are kept in storage next to the shelf's media, so the AI's
  // frames can be drawn on them again later (not only right after the check).
  // A frame that cannot be stored is still checked, just not redrawn later.
  const frameUrls: Record<string, string> = {};
  const run = crypto.randomUUID();
  const kept = await Promise.all(
    // With three photos or more, two video frames are enough: the same view
    // repeated six times only confuses the count (managers first, 10.12).
    frames.slice(0, manager && paths.length >= 3 ? 2 : 16).map(async (f, n) => {
      const b64 = f.replace(/^data:image\/jpeg;base64,/, '');
      if (b64.length <= 20) return null;
      const data = Buffer.from(b64, 'base64');
      const path = `${session.company.id}/${stocktakeId}/${locationId}/ai-${run}-${n}.jpg`;
      const { error: up } = await supabase.storage
        .from('stocktake-media')
        .upload(path, data, { contentType: 'image/jpeg' });
      if (up) return { data, path: null };
      const { data: s } = await supabase.storage
        .from('stocktake-media')
        .createSignedUrl(path, 60 * 30);
      if (s?.signedUrl) frameUrls[path] = s.signedUrl;
      return { data, path };
    }),
  );
  for (const k of kept) {
    if (!k) continue;
    images.push({ data: k.data, mediaType: 'image/jpeg' });
    sentPaths.push(k.path);
  }
  if (!images.length) return { error: 'ამ თაროს ფოტო ან ვიდეო არ აქვს.' };
  let warnings: AiWarning[] = [];
  let result: AiResult | undefined;

  try {
    // A shelf of many products goes in parts, three at a time: one request for
    // 115 of them wrote its answer for more than two minutes and was cut off.
    const parts = catalogueParts(catalogue);
    const done: { i: number; skus: string[]; analysis: ShelfAnalysis }[] = [];
    const failed = new Set<string>();
    let cause: unknown;
    let model = '';
    let inputTokens = 0;
    let outputTokens = 0;
    // Ends before the route's own limit (300 s), so the parts that did answer are kept.
    const signal = AbortSignal.timeout(260_000);
    await inTurns(
      parts.map((part, i) => ({ part, i })),
      3,
      async ({ part, i }) => {
        const skus = part.map((c) => c.sku);
        try {
          const r = await analyzeShelfImages({
            images,
            location: { code: location.code, name: location.name },
            catalogue: part,
            others:
              parts.length > 1
                ? parts.filter((p) => p !== part).flatMap((p) => p.map((c) => c.name))
                : [],
            reportUnknown: i === 0,
            perImage: manager,
            signal,
          });
          model = r.model;
          inputTokens += r.inputTokens;
          outputTokens += r.outputTokens;
          done.push({ i, skus, analysis: r.analysis });
        } catch (e) {
          cause = e;
          for (const s of skus) failed.add(s);
        }
      },
    );
    if (!done.length) throw cause;
    if (failed.size) aiUnavailable('check', cause, manager); // to the log only
    const analysis = joinParts(done.sort((a, b) => a.i - b.i));
    // Managers: the total of each product from the per-image counts (merge.ts).
    if (manager)
      for (const o of analysis.observations)
        o.detected_quantity = mergedQuantity(o, analysis.views ?? []);
    const items: AiItem[] = [];
    const seen = new Set<string>();
    for (const o of analysis.observations) {
      const p = byCode.get(o.sku);
      if (p) seen.add(o.sku);
      const exp = p ? (counted.get(p.id) ?? 0) : null;
      const g = grade(o, exp);
      items.push({
        product_id: p?.id,
        name: p?.name ?? (o.notes.slice(0, 120) || 'უცნობი'),
        code: p ? o.sku : '',
        counted: exp,
        detected: g.detected,
        confidence: g.confidence,
        status: g.status,
        needsBarcode: g.needsBarcode,
        notes: o.notes,
        boxes: cleanBoxes(o.boxes, images.length),
      });
    }
    for (const c of catalogue)
      if (!seen.has(c.sku))
        items.push({
          product_id: byCode.get(c.sku)?.id,
          name: c.name,
          code: c.sku,
          counted: c.expected_quantity,
          detected: 0,
          confidence: 0,
          status: 'partial',
          needsBarcode: false,
          notes: failed.has(c.sku)
            ? 'ეს პროდუქტი ამჯერად ვერ შემოწმდა — გაუშვი თავიდან.'
            : 'ფოტოებზე ვერ ვნახე — შეიძლება კადრში არ მოხვდა.',
        });
    const order = { mismatch: 0, unknown: 1, partial: 2, match: 3 };
    items.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name, 'ka'));
    result = {
      summary: failed.size
        ? `${catalogue.length}-დან ${failed.size} პროდუქტი ვერ შემოწმდა, გაუშვი თავიდან. ${analysis.summary}`
        : analysis.summary,
      quality: analysis.image_quality,
      items,
      paths: sentPaths,
    };
    const { error } = await supabase.from('shelf_ai_checks').insert({
      company_id: session.company.id,
      stocktake_id: stocktakeId,
      location_id: locationId,
      result,
      photos: images.length,
      model,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    });
    // A counter's result may not be storable (policy); the warnings still go back.
    if (error && manager) return { error: error.message };
    // For the counter: only counted products the photos show in another
    // quantity — never the balance, never unknown packs from the next shelf.
    warnings = items
      .filter((i) => i.status === 'mismatch' && (i.counted ?? 0) > 0 && i.code)
      .map((i) => ({ name: i.name, counted: i.counted ?? 0, detected: i.detected }));
  } catch (e) {
    return { error: aiUnavailable('check', e, manager) };
  }
  revalidatePath(`/count/${stocktakeId}/${locationId}/done`);
  return { warnings, result, frameUrls };
}

const MAX_CANDIDATES = 250;

export type PhotoMatch = {
  hits: ProductHit[];
  /** A name read from the package, for the new-product form when nothing fits. */
  guess: string;
  error?: string;
};

/**
 * The barcode won't read: a photo of the product instead. The model reads the
 * package and picks from what is booked on this shelf (then the rest of the
 * stocktake); a name search with what it read covers everything else.
 * The counter always picks — nothing is chosen for them.
 */
export async function identifyByPhoto(
  stocktakeId: string,
  locationId: string,
  photo: string,
): Promise<PhotoMatch> {
  const manager = isManager((await requireSession()).profile.role);
  if (!process.env.ANTHROPIC_API_KEY)
    return {
      hits: [],
      guess: '',
      error: aiUnavailable('identify', NO_KEY, manager),
    };
  const b64 = photo.replace(/^data:image\/jpeg;base64,/, '');
  if (b64.length < 100) return { hits: [], guess: '', error: 'ფოტო ვერ წავიკითხე.' };
  const supabase = await createClient();
  const over = await overQuota(supabase, manager);
  if (over) return { hits: [], guess: '', error: over };

  // This shelf's booked products first, then the rest of the stocktake's.
  const { data: book } = await supabase
    .from('stocktake_book')
    .select('product_id, location_id')
    .eq('stocktake_id', stocktakeId)
    .limit(5000);
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const pass of [true, false])
    for (const b of book ?? []) {
      const id = b.product_id as string;
      if (!id || seen.has(id) || (b.location_id === locationId) !== pass) continue;
      seen.add(id);
      ids.push(id);
    }
  const pick = ids.slice(0, MAX_CANDIDATES);
  const { data: prods } = pick.length
    ? await supabase
        .from('products')
        .select('id, sku, barcode, name, variant, unit, brand, visual_notes')
        .in('id', pick)
        .eq('active', true)
    : { data: [] };
  const refs = new Map<string, ProductHit>();
  const candidates: Candidate[] = (prods ?? []).map((p, i) => {
    const ref = `P${i + 1}`;
    refs.set(ref, {
      id: p.id,
      sku: p.sku,
      barcode: p.barcode,
      name: p.name,
      variant: p.variant,
      unit: p.unit,
    });
    return { ref, name: p.name, brand: p.brand, variant: p.variant, notes: p.visual_notes };
  });

  try {
    const r = await identifyProduct({
      image: Buffer.from(b64, 'base64'),
      mediaType: 'image/jpeg',
      candidates,
    });
    await logAiUsage(supabase, 'identify', IDENTIFY_MODEL, r.usage);
    const hits: ProductHit[] = [];
    const add = (p: ProductHit | undefined) => {
      if (p && !hits.some((h) => h.id === p.id)) hits.push(p);
    };
    for (const m of r.matches) if (m.confidence >= 0.3) add(refs.get(m.ref));
    const digits = r.barcode_digits.replace(/\D/g, '');
    if (digits.length >= 8) for (const p of await findProducts(digits).catch(() => [])) add(p);
    if (hits.length < 3 && r.name_guess.trim())
      for (const p of (await findProducts(r.name_guess).catch(() => [])).slice(0, 5)) add(p);
    return { hits: hits.slice(0, 6), guess: r.name_guess.trim() || r.label_text.trim() };
  } catch (e) {
    return { hits: [], guess: '', error: aiUnavailable('identify', e, manager) };
  }
}

/**
 * "დათვალე ფოტოთი" in the missed and re-check forms (Giorgi, 31.12): photos of one
 * known product, and how many of it they show. A proposal: nothing is written
 * here. Managers only while it is being tried. The balance is not sent.
 */
export async function countByPhoto(
  stocktakeId: string,
  productId: string,
  photos: string[],
): Promise<PhotoAdvice | { error: string }> {
  if (!isManager((await requireSession()).profile.role))
    return { error: 'ფოტოთი დათვლა ჯერ მხოლოდ მენეჯერს აქვს.' };
  if (!process.env.ANTHROPIC_API_KEY) return { error: aiUnavailable('identify', NO_KEY, true) };
  const images = photos
    .slice(0, 5)
    .map((p) => Buffer.from(p.replace(/^data:image\/jpeg;base64,/, ''), 'base64'))
    .filter((b) => b.length > 100);
  if (!images.length) return { error: 'ფოტო ვერ წავიკითხე.' };
  const supabase = await createClient();
  const over = await overQuota(supabase, true);
  if (over) return { error: over };
  // Both are read as the user: another company's form or product is not found.
  const [{ data: form }, { data: p }] = await Promise.all([
    supabase
      .from('stocktakes')
      .select('id')
      .eq('id', stocktakeId)
      .eq('status', 'open')
      .in('form_kind', ['missed', 'review'])
      .maybeSingle<{ id: string }>(),
    supabase.from('products').select('name, brand, variant, unit').eq('id', productId).maybeSingle<{
      name: string;
      brand: string | null;
      variant: string | null;
      unit: string | null;
    }>(),
  ]);
  if (!form || !p) return { error: 'ეს ფორმა დახურულია.' };
  if (!countableUnit(p.unit)) return { error: 'ეს პროდუქტი ცალობით არ ითვლება — ჩაწერე ხელით.' };
  try {
    const { usage, ...seen } = await countUnits(
      images,
      [p.name, p.brand, p.variant].filter(Boolean).join(' | '),
    );
    await logAiUsage(supabase, 'identify', VISION_MODEL, usage);
    return photoAdvice(seen);
  } catch (e) {
    return { error: aiUnavailable('identify', e, true) };
  }
}

export type AssetGuess = {
  kind: string;
  brand: string;
  model: string;
  serial: string;
  /** A suggestion only; the counter picks the condition. */
  condition?: 'new' | 'good' | 'damaged' | 'writeoff';
  damage?: string;
  error?: string;
};

/**
 * A photo of a fixed asset (or its plate): what it is, maker, model, serial.
 * Fills the counter's card; the counter checks and corrects it.
 */
export async function readAssetByPhoto(photo: string): Promise<AssetGuess> {
  const manager = isManager((await requireSession()).profile.role);
  const empty = { kind: '', brand: '', model: '', serial: '' };
  if (!process.env.ANTHROPIC_API_KEY)
    return { ...empty, error: aiUnavailable('identify', NO_KEY, manager) };
  const b64 = photo.replace(/^data:image\/jpeg;base64,/, '');
  if (b64.length < 100) return { ...empty, error: 'ფოტო ვერ წავიკითხე.' };
  const supabase = await createClient();
  const over = await overQuota(supabase, manager);
  if (over) return { ...empty, error: over };
  try {
    const r = await readAssetPhoto({ image: Buffer.from(b64, 'base64'), mediaType: 'image/jpeg' });
    await logAiUsage(supabase, 'identify', IDENTIFY_MODEL, r.usage);
    return {
      kind: r.kind.trim(),
      brand: r.brand.trim(),
      model: r.model.trim(),
      serial: r.serial.trim(),
      condition: r.condition === 'unknown' ? undefined : r.condition,
      damage: r.damage.trim(),
    };
  } catch (e) {
    return { ...empty, error: aiUnavailable('identify', e, manager) };
  }
}

export type VinInfo = { make: string; model: string; year: string; error?: string };

/**
 * A vehicle's VIN (17 characters) → maker, model, year, from the NHTSA vPIC
 * open database. Best for cars sold in the US; others may come back partly empty.
 */
export async function decodeVin(raw: string): Promise<VinInfo> {
  await requireSession();
  const vin = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const empty = { make: '', model: '', year: '' };
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin))
    return { ...empty, error: 'VIN უნდა იყოს 17 სიმბოლო (I, O, Q არ გამოიყენება).' };
  try {
    const res = await fetch(
      `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${vin}?format=json`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (!res.ok) return { ...empty, error: 'VIN-ის ბაზა ახლა არ პასუხობს.' };
    const j = (await res.json()) as { Results?: Record<string, string>[] };
    const r = j.Results?.[0] ?? {};
    const out = { make: r.Make ?? '', model: r.Model ?? '', year: r.ModelYear ?? '' };
    if (!out.make && !out.model) return { ...out, error: 'ამ VIN-ზე მონაცემი ვერ ვიპოვე.' };
    return out;
  } catch {
    return { ...empty, error: 'VIN-ის ბაზა ახლა არ პასუხობს.' };
  }
}

export type AssetPhotoCheck = {
  verdict: 'match' | 'mismatch' | 'unsure';
  seen: string;
  reason: string;
  /** Register lines that fit the photo better, not yet counted. */
  candidates: { invNo: string; name: string; room: string | null }[];
  error?: string;
};

/**
 * After an asset's photos: do they show what its register line says? A
 * warning and better-fitting register lines; nothing is changed.
 */
export async function checkAssetPhotos(
  stocktakeId: string,
  checkId: string,
): Promise<AssetPhotoCheck> {
  const manager = isManager((await requireSession()).profile.role);
  const none: AssetPhotoCheck = { verdict: 'unsure', seen: '', reason: '', candidates: [] };
  if (!process.env.ANTHROPIC_API_KEY)
    return { ...none, error: aiUnavailable('check', NO_KEY, manager) };
  const supabase = await createClient();
  const over = await overQuota(supabase, manager);
  if (over) return { ...none, error: over };
  const { data: chk } = await supabase
    .from('asset_checks')
    .select('id, name, brand, model, register_id')
    .eq('id', checkId)
    .eq('stocktake_id', stocktakeId)
    .maybeSingle<{
      id: string;
      name: string;
      brand: string | null;
      model: string | null;
      register_id: string | null;
    }>();
  if (!chk) return { ...none, error: 'ჩანაწერი ვერ ვიპოვე.' };
  const { data: media } = await supabase
    .from('stocktake_media')
    .select('path, kind, poster_path')
    .eq('asset_check_id', checkId)
    .order('created_at')
    .limit(3);
  const images: { data: Buffer; mediaType: 'image/jpeg' | 'image/png' | 'image/webp' }[] = [];
  for (const m of media ?? []) {
    const path = m.kind === 'video' ? m.poster_path : m.path;
    if (!path) continue;
    const { data } = await supabase.storage.from('stocktake-media').download(path);
    if (!data) continue;
    const type = data.type === 'image/png' || data.type === 'image/webp' ? data.type : 'image/jpeg';
    images.push({ data: Buffer.from(await data.arrayBuffer()), mediaType: type });
  }
  if (!images.length) return none;
  const expected = [chk.name, chk.brand, chk.model].filter(Boolean).join(' · ');
  try {
    const { matchAssetPhotos } = await import('@/lib/verification/match-asset');
    const r = await matchAssetPhotos({ images, expected });
    await logAiUsage(supabase, 'identify', IDENTIFY_MODEL, r.usage);
    let candidates: AssetPhotoCheck['candidates'] = [];
    if (r.verdict === 'mismatch') {
      // Register lines of the same brand / model, not counted yet.
      const words = [r.brand, r.model]
        .flatMap((w) => w.split(/[\s,/]+/))
        .map((w) => w.replace(/[%_,()"\\]/g, '').trim())
        .filter((w) => w.length >= 3)
        .slice(0, 4);
      if (words.length) {
        const { data: reg } = await supabase
          .from('asset_register')
          .select('id, inv_no, name, room, brand, model')
          .eq('stocktake_id', stocktakeId)
          .or(words.flatMap((w) => [`name.ilike.%${w}%`, `brand.ilike.%${w}%`]).join(','))
          .limit(30);
        const { data: done } = await supabase
          .from('asset_checks')
          .select('register_id')
          .eq('stocktake_id', stocktakeId)
          .not('register_id', 'is', null);
        const counted = new Set((done ?? []).map((d) => d.register_id as string));
        candidates = (reg ?? [])
          .filter((x) => !counted.has(x.id) && x.id !== chk.register_id)
          .slice(0, 4)
          .map((x) => ({ invNo: x.inv_no, name: x.name, room: x.room }));
      }
    }
    return { verdict: r.verdict, seen: r.seen, reason: r.reason, candidates };
  } catch (e) {
    return {
      ...none,
      error: aiUnavailable('check', e, manager),
    };
  }
}
