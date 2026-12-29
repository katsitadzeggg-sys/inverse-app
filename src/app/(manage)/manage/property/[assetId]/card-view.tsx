'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Card, Field, inputClass } from '@/components/ui';
import { createClient } from '@/lib/supabase/client';
import { shrink } from '@/lib/shrink-photo';
import {
  ASSET_KIND,
  categoryOf,
  dmy,
  EVENT_IN,
  EVENT_OUT,
  fileTag,
  eventLabel,
  LEASE_STATE,
  lari,
  leaseState,
  rentDue,
} from '@/lib/property';
import { addEvent, addLease, cancelEvent, cancelPhoto, endLease, setPhotos } from '../actions';
import AssetForm from '../asset-form';
import { Result, Sure, useRun } from '../bits';
import type { PropertyAsset, PropertyEvent, PropertyLease } from '../load';

export type Photo = { url: string; path: string; off: boolean; name: string };
export type AccrualLine = {
  period_from: string;
  period_to: string;
  months: number;
  amount: number;
};

function Photos({
  asset,
  photos,
  company,
}: {
  asset: PropertyAsset;
  photos: Photo[];
  company: string;
}) {
  const { state, setState, pending, run } = useRun();
  const [busy, setBusy] = useState(false);
  const shown = photos.filter((p) => !p.off);
  const gone = photos.filter((p) => p.off);
  async function add(files: FileList) {
    setBusy(true);
    try {
      const supabase = createClient();
      const paths = [...asset.photos];
      for (const f of [...files].slice(0, 20 - paths.length)) {
        const blob = await shrink(f);
        const path = `${company}/property/${asset.id}/${fileTag(asset.inv_no)}${crypto.randomUUID()}.jpg`;
        const { error } = await supabase.storage
          .from('stocktake-media')
          .upload(path, blob, { contentType: blob.type || 'image/jpeg' });
        if (error) throw error;
        paths.push(path);
      }
      run(() => setPhotos(asset.id, paths));
    } catch {
      setState({ error: 'ფოტო ვერ აიტვირთა. სცადე თავიდან.' });
    }
    setBusy(false);
  }
  return (
    <Card title="ფოტო">
      <div className="grid gap-3">
        <div className="grid grid-cols-3 gap-2">
          {shown.map((p) => (
            <div key={p.path} className="grid gap-1">
              <a href={p.url} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.url}
                  alt={`${p.name} ${asset.name}`}
                  className="aspect-square w-full rounded-xl object-cover"
                />
              </a>
              <a
                href={`${p.url}&download=${encodeURIComponent(`${p.name}.jpg`)}`}
                className="text-sm font-semibold text-[#155c39] hover:underline"
                title="ფოტოს ჩამოტვირთვა ამ სახელით"
              >
                ⬇ {p.name}
              </a>
              <Sure
                label="გაუქმება"
                ask="ნამდვილად?"
                pending={busy || pending}
                onYes={() => run(() => cancelPhoto(asset.id, p.path, true))}
              />
            </div>
          ))}
        </div>
        {gone.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-ink-soft">
              გაუქმებული ფოტოები ({gone.length})
            </summary>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {gone.map((p) => (
                <div key={p.path} className="grid gap-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={p.url}
                    alt={`${p.name} ${asset.name} (გაუქმებული)`}
                    className="aspect-square w-full rounded-xl object-cover opacity-50"
                  />
                  <span className="text-sm text-ink-soft">{p.name}</span>
                  <button
                    type="button"
                    disabled={busy || pending}
                    onClick={() => run(() => cancelPhoto(asset.id, p.path, false))}
                    className="text-left text-xs text-[#155c39] hover:underline"
                  >
                    დაბრუნება
                  </button>
                </div>
              ))}
            </div>
          </details>
        )}
        <label className="cursor-pointer rounded-control border border-rule-strong px-3 py-2 text-center text-sm">
          {busy || pending ? 'იტვირთება…' : '📷 ფოტოს დამატება'}
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={busy || pending}
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) void add(e.target.files);
            }}
          />
        </label>
        <Result state={state} />
      </div>
    </Card>
  );
}

function Events({
  asset,
  events,
  today,
}: {
  asset: PropertyAsset;
  events: PropertyEvent[];
  today: string;
}) {
  const { state, pending, run } = useRun();
  const [kind, setKind] = useState('');
  const out = kind.startsWith('out:');
  return (
    <Card title="მოძრაობის ისტორია">
      <div className="grid gap-4">
        <ul className="grid gap-2">
          {events.map((e) => (
            <li
              key={e.id}
              className={`rounded-xl border border-rule p-3 text-sm ${e.cancelled_at ? 'opacity-60' : ''}`}
            >
              <p className="flex justify-between gap-3">
                <span className={e.cancelled_at ? 'line-through' : ''}>
                  <b>{e.direction === 'in' ? '↓ მიღება' : '↑ გასვლა'}</b> ·{' '}
                  {eventLabel(e.direction, e.kind)}
                </span>
                <span className="whitespace-nowrap tabular-nums">{lari(e.amount)}</span>
              </p>
              <p className="flex flex-wrap items-center justify-between gap-2 text-ink-soft">
                <span>
                  {dmy(e.happened_on)}
                  {e.document_no && ` · ${e.document_no}`}
                  {e.leaves && ' · აქტივი გავიდა'}
                  {e.note && ` · ${e.note}`}
                </span>
                {e.cancelled_at ? (
                  <span>გაუქმებული</span>
                ) : (
                  <Sure
                    label="გაუქმება"
                    ask="ნამდვილად?"
                    pending={pending}
                    onYes={() => run(() => cancelEvent(e.id))}
                  />
                )}
              </p>
            </li>
          ))}
          {!events.length && <li className="text-sm text-ink-faint">ჯერ ცარიელია.</li>}
        </ul>
        {!asset.out_on && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const fd = new FormData(form);
              run(
                () => addEvent(asset.id, fd),
                () => {
                  form.reset();
                  setKind('');
                },
              );
            }}
            className="grid gap-3 border-t border-rule pt-4 sm:grid-cols-2"
          >
            <div className="sm:col-span-2">
              <Field label="ახალი მოვლენა">
                <select
                  name="kind"
                  required
                  value={kind}
                  onChange={(e) => setKind(e.target.value)}
                  className={inputClass}
                >
                  <option value="">აირჩიე</option>
                  <optgroup label="მიღება">
                    {Object.entries(EVENT_IN).map(([k, v]) => (
                      <option key={k} value={`in:${k}`}>
                        {v}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="გასვლა">
                    {Object.entries(EVENT_OUT).map(([k, v]) => (
                      <option key={k} value={`out:${k}`}>
                        {v}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </Field>
            </div>
            <Field label="თარიღი">
              <input type="date" name="on" required defaultValue={today} className={inputClass} />
            </Field>
            <Field label="თანხა, ₾">
              <input name="amount" inputMode="decimal" className={inputClass} />
            </Field>
            <Field label="დოკუმენტი №">
              <input name="document" maxLength={120} className={inputClass} />
            </Field>
            <Field label="შენიშვნა">
              <input name="note" maxLength={1000} className={inputClass} />
            </Field>
            {out && (
              <label key={kind} className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" name="leaves" defaultChecked={kind !== 'out:capital_use'} />
                აქტივი მთლიანად გავიდა (ცვეთა ამ დღეს შეწყდება)
              </label>
            )}
            <Button type="submit" disabled={pending} className="sm:col-span-2">
              ჩაწერა
            </Button>
          </form>
        )}
        <Result state={state} />
      </div>
    </Card>
  );
}

function Leases({
  asset,
  leases,
  today,
}: {
  asset: PropertyAsset;
  leases: PropertyLease[];
  today: string;
}) {
  const { state, pending, run } = useRun();
  return (
    <Card title="იჯარა">
      <div className="grid gap-4">
        {leases.map((l) => {
          const s = leaseState(l, today);
          return (
            <div key={l.id} className="grid gap-1 rounded-xl border border-rule p-3 text-sm">
              <p className="flex justify-between gap-3">
                <b>{l.lessee}</b>
                <span
                  className={
                    s === 'expired' || s === 'ending'
                      ? 'font-semibold text-mismatch'
                      : 'text-ink-soft'
                  }
                >
                  {LEASE_STATE[s]}
                </span>
              </p>
              <p className="text-ink-soft">
                {dmy(l.starts_on)} – {dmy(l.ends_on)}
                {l.contract_no && ` · ${l.contract_no}`} · {lari(l.monthly_rent)} თვეში
              </p>
              <p>
                დარიცხულია დღემდე: <b className="tabular-nums">{lari(rentDue(l, today))}</b>
              </p>
              {!l.returned_on && (
                <p className="flex gap-4">
                  <Sure
                    label="დღეს დაბრუნდა"
                    ask="დაბრუნდა?"
                    pending={pending}
                    onYes={() => run(() => endLease(l.id, today))}
                  />
                  <Sure
                    label="შეცდომით ჩაიწერა"
                    ask="გავაუქმო?"
                    pending={pending}
                    onYes={() => run(() => endLease(l.id, null))}
                  />
                </p>
              )}
            </div>
          );
        })}
        {!asset.out_on && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-[#155c39]">
              + იჯარით გაცემა
            </summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const fd = new FormData(form);
                run(
                  () => addLease(asset.id, fd),
                  () => form.reset(),
                );
              }}
              className="mt-3 grid gap-3 sm:grid-cols-2"
            >
              <Field label="მოიჯარე">
                <input name="lessee" required maxLength={200} className={inputClass} />
              </Field>
              <Field label="ს/კ ან პ/ნ">
                <input name="code" maxLength={40} className={inputClass} />
              </Field>
              <Field label="დაწყება">
                <input type="date" name="from" required className={inputClass} />
              </Field>
              <Field label="დასრულება">
                <input type="date" name="to" required className={inputClass} />
              </Field>
              <Field label="ქირა თვეში, ₾">
                <input name="rent" required inputMode="decimal" className={inputClass} />
              </Field>
              <Field label="ხელშეკრულება №">
                <input name="contract" maxLength={120} className={inputClass} />
              </Field>
              <Button type="submit" disabled={pending} className="sm:col-span-2">
                ჩაწერა
              </Button>
            </form>
          </details>
        )}
        <Result state={state} />
      </div>
    </Card>
  );
}

/** One asset: its card on the left; photos, history, leases and depreciation on the right. */
export default function CardView({
  asset,
  photos,
  events,
  leases,
  lines,
  company,
  today,
}: {
  asset: PropertyAsset;
  photos: Photo[];
  events: PropertyEvent[];
  leases: PropertyLease[];
  lines: AccrualLine[];
  company: string;
  today: string;
}) {
  const worn = lines.reduce((s, l) => s + l.amount, 0);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <Link href="/manage/property" className="text-sm text-[#155c39] hover:underline">
          ← რეესტრი
        </Link>
        <h2 className="text-lg font-semibold">
          {asset.inv_no} · {asset.name}
        </h2>
        <span className="text-sm text-ink-soft">
          {ASSET_KIND[asset.kind]} · {categoryOf(asset.category).label}
        </span>
        {asset.out_on && (
          <span className="rounded-full bg-mismatch/15 px-3 py-1 text-sm font-semibold text-mismatch">
            გავიდა {dmy(asset.out_on)}
          </span>
        )}
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="ბარათი">
          <AssetForm asset={asset} />
        </Card>
        <div className="grid gap-4">
          <Card title="ცვეთა">
            <div className="grid gap-2 text-sm">
              <p className="flex justify-between">
                <span>ღირებულება</span>
                <b className="tabular-nums">{lari(asset.value) || 'არ არის მითითებული'}</b>
              </p>
              <p className="flex justify-between">
                <span>დარიცხული ცვეთა</span>
                <b className="tabular-nums">{lari(worn)}</b>
              </p>
              {asset.value != null && (
                <p className="flex justify-between border-t border-rule pt-2">
                  <span>ღირებულება ცვეთის შემდეგ</span>
                  <b className="tabular-nums">{lari(asset.value - worn)}</b>
                </p>
              )}
              {lines.map((l) => (
                <p key={l.period_to} className="flex justify-between text-ink-soft">
                  <span>
                    {dmy(l.period_from)} – {dmy(l.period_to)} · {l.months} თვე
                  </span>
                  <span className="tabular-nums">{lari(l.amount)}</span>
                </p>
              ))}
            </div>
          </Card>
          <Events asset={asset} events={events} today={today} />
          <Leases asset={asset} leases={leases} today={today} />
          <Photos asset={asset} photos={photos} company={company} />
        </div>
      </div>
    </div>
  );
}
