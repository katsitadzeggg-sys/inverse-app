'use client';

import { useState } from 'react';
import MapPicker from '@/components/map-picker';
import { Button, Field, inputClass } from '@/components/ui';
import { ASSET_CONDITION, CATEGORIES, categoryOf, type AssetKind } from '@/lib/property';
import { saveAsset } from './actions';
import { Result, useRun } from './bits';
import type { PropertyAsset } from './load';

/** The asset's card: what it is, where it is, its value and life. */
export default function AssetForm({ asset }: { asset?: PropertyAsset }) {
  const { state, pending, run } = useRun();
  const [kind, setKind] = useState<AssetKind>(asset?.kind ?? 'movable');
  const [cat, setCat] = useState(asset?.category ?? 'other');
  const [years, setYears] = useState(
    asset?.life_months ? String(Math.round((asset.life_months / 12) * 100) / 100) : '',
  );
  const [place, setPlace] = useState(asset?.place ?? '');
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(
    asset?.lat != null && asset.lng != null ? { lat: asset.lat, lng: asset.lng } : null,
  );
  const [map, setMap] = useState(false);
  const c = categoryOf(cat);
  const cats = CATEGORIES.filter((x) => x.kind === kind || x.key === 'other');

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        run(() => saveAsset(asset?.id ?? null, fd));
      }}
      className="grid gap-3"
    >
      <div className="grid grid-cols-2 gap-2">
        {(['movable', 'immovable'] as const).map((k) => (
          <label
            key={k}
            className={`cursor-pointer rounded-control border px-3 py-2 text-center text-sm ${
              kind === k
                ? 'border-[#1f7a4d] bg-[#1f7a4d] font-semibold text-white'
                : 'border-rule-strong'
            }`}
          >
            <input
              type="radio"
              name="kind"
              value={k}
              checked={kind === k}
              onChange={() => {
                setKind(k);
                setCat('other');
              }}
              className="sr-only"
            />
            {k === 'movable' ? 'მოძრავი' : 'უძრავი'}
          </label>
        ))}
      </div>
      <Field label="საინვენტარო ნომერი">
        <input
          name="inv_no"
          required
          maxLength={80}
          defaultValue={asset?.inv_no}
          className={inputClass}
        />
      </Field>
      <Field label="დასახელება">
        <input
          name="name"
          required
          maxLength={300}
          defaultValue={asset?.name}
          className={inputClass}
        />
      </Field>
      <Field label="სახე">
        <select
          name="category"
          value={cat}
          onChange={(e) => {
            const next = categoryOf(e.target.value);
            setCat(next.key);
            if (next.years) setYears(String(next.years));
          }}
          className={inputClass}
        >
          {cats.map((x) => (
            <option key={x.key} value={x.key}>
              {x.label}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="ღირებულება, ₾">
          <input
            name="value"
            inputMode="decimal"
            defaultValue={asset?.value ?? ''}
            className={inputClass}
          />
        </Field>
        <Field label="ნარჩენი ღირებულება, ₾">
          <input
            name="residual"
            inputMode="decimal"
            defaultValue={asset?.residual ?? 0}
            className={inputClass}
          />
        </Field>
      </div>
      {c.none ? (
        <p className="rounded-control bg-ink/5 px-3 py-2 text-sm text-ink-soft">
          ამ სახის აქტივს ცვეთა არ ერიცხება (ბრძანება №289, მუხლი 3).
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="მომსახურების ვადა, წელი"
            hint={c.years ? `№289, კოდი ${c.code}: მინიმუმ ${c.years} წ.` : 'ვადა ხელით მიუთითე'}
          >
            <input
              name="life_years"
              inputMode="decimal"
              value={years}
              onChange={(e) => setYears(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="ცვეთის დაწყება" hint="ექსპლუატაციაში შესვლის ან შეფასების დღე">
            <input
              name="start_on"
              type="date"
              defaultValue={asset?.start_on ?? ''}
              className={inputClass}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="depreciable" defaultChecked={asset?.depreciable ?? true} />
            ცვეთა ერიცხება
          </label>
        </div>
      )}
      <Field label={kind === 'immovable' ? 'მისამართი' : 'ადგილი (შენობა, ოთახი)'}>
        <input
          name="place"
          maxLength={300}
          value={place}
          onChange={(e) => setPlace(e.target.value)}
          className={inputClass}
        />
      </Field>
      <input type="hidden" name="lat" value={point?.lat ?? ''} />
      <input type="hidden" name="lng" value={point?.lng ?? ''} />
      {kind === 'immovable' && (
        <>
          <button
            type="button"
            onClick={() => setMap(true)}
            className="rounded-control border border-rule-strong px-3 py-2 text-sm"
          >
            📍{' '}
            {point ? `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)} — შეცვლა` : 'წერტილი რუკაზე'}
          </button>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="საკადასტრო კოდი">
              <input
                name="cadastral"
                maxLength={60}
                defaultValue={asset?.cadastral ?? ''}
                className={inputClass}
              />
            </Field>
            <Field label="ფართობი, მ²">
              <input
                name="area"
                inputMode="decimal"
                defaultValue={asset?.area ?? ''}
                className={inputClass}
              />
            </Field>
          </div>
        </>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="პასუხისმგებელი პირი">
          <input
            name="responsible"
            maxLength={200}
            defaultValue={asset?.responsible ?? ''}
            className={inputClass}
          />
        </Field>
        <Field label="მდგომარეობა">
          <select name="condition" defaultValue={asset?.condition ?? 'good'} className={inputClass}>
            {Object.entries(ASSET_CONDITION).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="სერიული ნომერი">
          <input
            name="serial"
            maxLength={200}
            defaultValue={asset?.serial ?? ''}
            className={inputClass}
          />
        </Field>
        <Field label="ჯგუფი">
          <input
            name="group_name"
            maxLength={200}
            defaultValue={asset?.group_name ?? ''}
            className={inputClass}
          />
        </Field>
      </div>
      <Field label="შენიშვნა">
        <textarea
          name="note"
          rows={2}
          maxLength={1000}
          defaultValue={asset?.note ?? ''}
          className={inputClass}
        />
      </Field>
      <Result state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? '…' : asset ? 'შენახვა' : 'დამატება'}
      </Button>
      {map && (
        <MapPicker
          start={point}
          onClose={() => setMap(false)}
          onPick={(p, a) => {
            setPoint(p);
            if (a) setPlace(a);
            setMap(false);
          }}
        />
      )}
    </form>
  );
}
