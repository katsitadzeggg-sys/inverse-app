'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { categoryOf, propertyError } from '@/lib/property';
import type { FormState } from '@/app/(count)/count/actions';

const text = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim() || null;
const num = (fd: FormData, k: string) => {
  const v = text(fd, k)?.replace(/\s/g, '').replace(',', '.');
  return v && Number.isFinite(Number(v)) ? Number(v) : null;
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/;

/** The section is on for this company and the person manages it (the database checks again). */
async function manager() {
  const s = await requireSession();
  const ok = s.company.property_on && (s.profile.role === 'owner' || s.profile.role === 'admin');
  return ok ? { ...s, supabase: await createClient() } : null;
}
const NO: FormState = { error: 'მხოლოდ მენეჯერს შეუძლია.' };
const done = (notice: string): FormState => {
  revalidatePath('/manage/property', 'layout');
  return { notice };
};

/** Add an asset (id null) or save its card. */
export async function saveAsset(id: string | null, fd: FormData): Promise<FormState> {
  const m = await manager();
  if (!m) return NO;
  const inv_no = text(fd, 'inv_no');
  const name = text(fd, 'name');
  if (!inv_no || !name) return { error: 'ჩაწერე საინვენტარო ნომერი და დასახელება.' };
  const category = categoryOf(text(fd, 'category') ?? 'other');
  const years = num(fd, 'life_years');
  const depreciable = !category.none && fd.get('depreciable') === 'on';
  if (
    depreciable &&
    years != null &&
    category.years != null &&
    years < category.years &&
    !text(fd, 'note')
  )
    return {
      error: `ვადა №289 ბრძანების მინიმუმზე (${category.years} წ.) ნაკლებია. დასაბუთება შენიშვნაში ჩაწერე.`,
    };
  const start = text(fd, 'start_on');
  const row = {
    inv_no,
    name,
    kind: fd.get('kind') === 'immovable' ? 'immovable' : 'movable',
    category: category.key,
    group_name: text(fd, 'group_name'),
    condition: ['good', 'damaged', 'writeoff'].includes(String(fd.get('condition')))
      ? String(fd.get('condition'))
      : 'good',
    place: text(fd, 'place'),
    responsible: text(fd, 'responsible'),
    serial: text(fd, 'serial'),
    cadastral: text(fd, 'cadastral'),
    area: num(fd, 'area'),
    lat: num(fd, 'lat'),
    lng: num(fd, 'lng'),
    note: text(fd, 'note'),
    value: num(fd, 'value'),
    residual: num(fd, 'residual') ?? 0,
    start_on: start && DATE.test(start) ? start : null,
    life_months: years ? Math.max(1, Math.round(years * 12)) : null,
    depreciable,
  };
  const { error } = id
    ? await m.supabase.from('property_assets').update(row).eq('id', id)
    : await m.supabase.from('property_assets').insert({ ...row, company_id: m.company.id });
  if (error) return { error: propertyError(error.message) };
  return done(id ? '✓ შენახულია' : `✓ ${name} დაემატა`);
}

/** Photos are uploaded by the browser to the company's own folder; here they join the asset. */
export async function setPhotos(id: string, paths: string[]): Promise<FormState> {
  const m = await manager();
  if (!m) return NO;
  const own = `${m.company.id}/property/${id}/`;
  if (
    !UUID.test(id) ||
    paths.length > 20 ||
    paths.some((p) => !p.startsWith(own) || p.includes('..'))
  )
    return { error: 'ფოტო ვერ დაემატა.' };
  const { error } = await m.supabase.from('property_assets').update({ photos: paths }).eq('id', id);
  return error ? { error: propertyError(error.message) } : done('✓ ფოტო დაემატა');
}

/** Cancel a wrong photo, or bring it back. The file stays; the count is not touched. */
export async function cancelPhoto(id: string, path: string, off: boolean): Promise<FormState> {
  const m = await manager();
  if (!m) return NO;
  if (!UUID.test(id)) return { error: 'ფოტო ვერ ვიპოვე.' };
  const { data: a } = await m.supabase
    .from('property_assets')
    .select('photos, photos_off, source_check')
    .eq('id', id)
    .eq('company_id', m.company.id)
    .maybeSingle<{ photos: string[]; photos_off: string[]; source_check: string | null }>();
  if (!a) return { error: 'ფოტო ვერ ვიპოვე.' };
  let mine = a.photos.includes(path);
  if (!mine && a.source_check) {
    const { data } = await m.supabase
      .from('stocktake_media')
      .select('path')
      .eq('asset_check_id', a.source_check)
      .eq('path', path)
      .limit(1);
    mine = !!data?.length;
  }
  if (!mine) return { error: 'ფოტო ვერ ვიპოვე.' };
  const rest = a.photos_off.filter((p) => p !== path);
  const { error } = await m.supabase
    .from('property_assets')
    .update({ photos_off: off ? [...rest, path] : rest })
    .eq('id', id);
  if (error) return { error: propertyError(error.message) };
  return done(off ? '✓ ფოტო გაუქმდა, ისტორიაში რჩება' : '✓ ფოტო დაბრუნდა');
}

async function call(fn: string, args: Record<string, unknown>, notice: string): Promise<FormState> {
  const m = await manager();
  if (!m) return NO;
  const { error } = await m.supabase.rpc(fn, args);
  return error ? { error: propertyError(error.message) } : done(notice);
}

export async function addEvent(asset: string, fd: FormData): Promise<FormState> {
  const [direction, kind] = String(fd.get('kind') ?? '').split(':');
  const on = text(fd, 'on');
  if (!kind || !on || !DATE.test(on)) return { error: 'აირჩიე სახე და თარიღი.' };
  return call(
    'property_event_add',
    {
      p_asset: asset,
      p_direction: direction,
      p_kind: kind,
      p_on: on,
      p_amount: num(fd, 'amount'),
      p_document: text(fd, 'document'),
      p_note: text(fd, 'note'),
      p_leaves: direction === 'out' && fd.get('leaves') === 'on',
    },
    '✓ ჩაიწერა',
  );
}
export async function cancelEvent(id: string): Promise<FormState> {
  return call('property_event_cancel', { p_event: id }, '✓ გაუქმდა, ისტორიაში რჩება');
}

export async function addLease(asset: string, fd: FormData): Promise<FormState> {
  const from = text(fd, 'from');
  const to = text(fd, 'to');
  const rent = num(fd, 'rent');
  const lessee = text(fd, 'lessee');
  if (!lessee || !from || !to || rent == null) return { error: 'შეავსე მოიჯარე, ვადა და ქირა.' };
  if (to < from) return { error: 'დასასრული დაწყებამდეა.' };
  return call(
    'property_lease_add',
    {
      p_asset: asset,
      p_lessee: lessee,
      p_code: text(fd, 'code'),
      p_contract: text(fd, 'contract'),
      p_from: from,
      p_to: to,
      p_rent: rent,
      p_note: text(fd, 'note'),
    },
    '✓ იჯარა ჩაიწერა',
  );
}
export async function endLease(id: string, returned: string | null): Promise<FormState> {
  if (returned && !DATE.test(returned)) return { error: 'თარიღი არასწორია.' };
  return call(
    'property_lease_end',
    { p_lease: id, p_returned: returned },
    returned ? '✓ დაბრუნება ჩაიწერა' : '✓ გაუქმდა',
  );
}

export async function accrue(to: string): Promise<FormState> {
  if (!DATE.test(to)) return { error: 'აირჩიე თარიღი.' };
  return call('property_accrue', { p_to: to }, '✓ ცვეთა დაირიცხა');
}
export async function cancelAccrual(id: string): Promise<FormState> {
  return call('property_accrual_cancel', { p_accrual: id }, '✓ დარიცხვა გაუქმდა');
}

export async function importCount(stocktake: string): Promise<FormState> {
  const m = await manager();
  if (!m) return NO;
  const { data, error } = await m.supabase.rpc('property_import_count', { p_stocktake: stocktake });
  if (error) return { error: propertyError(error.message) };
  return done(
    data ? `✓ დაემატა ${data} აქტივი` : 'ახალი აქტივი არ არის: ყველა ნომერი უკვე რეესტრშია.',
  );
}

export async function groupCategory(fd: FormData): Promise<FormState> {
  const m = await manager();
  if (!m) return NO;
  const c = categoryOf(String(fd.get('category') ?? 'other'));
  const { data, error } = await m.supabase.rpc('property_group_category', {
    p_group: text(fd, 'group'),
    p_category: c.key,
    p_life: c.years ? c.years * 12 : null,
    p_depreciable: !c.none,
  });
  return error ? { error: propertyError(error.message) } : done(`✓ შეიცვალა ${data} აქტივი`);
}

export type ValueRow = {
  inv_no: string;
  value: number | null;
  residual: number | null;
  life_months: number | null;
  start_on: string | null;
};
export async function setValues(rows: ValueRow[]): Promise<FormState> {
  const m = await manager();
  if (!m) return NO;
  if (!rows.length) return { error: 'ფაილში სტრიქონები ვერ ვიპოვე.' };
  const { data, error } = await m.supabase.rpc('property_set_values', { p_rows: rows });
  if (error) return { error: propertyError(error.message) };
  const miss = (data ?? []) as string[];
  return done(
    `✓ განახლდა ${rows.length - miss.length} აქტივი` +
      (miss.length
        ? `. რეესტრში ვერ ვიპოვე ${miss.length}: ${miss.slice(0, 10).join(', ')}${miss.length > 10 ? '…' : ''}`
        : ''),
  );
}
