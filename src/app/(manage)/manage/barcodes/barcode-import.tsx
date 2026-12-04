'use client';

import { useState } from 'react';
import readXlsxFile from 'read-excel-file';
import { addCatalog, bookProducts, linkCodes } from './actions';

const CODE = /(შტრიხ|ბარკოდ|barcode|ean|штрих)/i;
const NAME = /(ნომენკლ|დასახ|სახელ|name|наимен|номенкл)/i;
const UNIT = /^(ერთ|ზომ|unit|uom|ед)/i;
const SUPPLIER = /(მომწოდ|supplier|vendor|поставщ)/i;

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Rows → the codes listed under each name. */
function codesByName(rows: unknown[][]): {
  by: Map<string, Set<string>>;
  info: Map<string, { name: string; unit: string; supplier: string }>;
  lines: number;
} {
  const head = rows[0]?.map((c) => String(c ?? '')) ?? [];
  let ci = head.findIndex((h) => CODE.test(h));
  let ni = head.findIndex((h) => NAME.test(h));
  const start = ci >= 0 && ni >= 0 ? 1 : 0;
  if (ci < 0) ci = 0;
  if (ni < 0) ni = 1;
  const ui = start ? head.findIndex((h) => UNIT.test(h.trim())) : -1;
  const by = new Map<string, Set<string>>();
  const si = start ? head.findIndex((h) => SUPPLIER.test(h)) : -1;
  const info = new Map<string, { name: string; unit: string; supplier: string }>();
  let lines = 0;
  for (const r of rows.slice(start)) {
    const code = String(r[ci] ?? '').trim();
    const name = norm(String(r[ni] ?? ''));
    if (!code || !name) continue;
    lines++;
    if (!by.has(name)) {
      by.set(name, new Set());
      info.set(name, {
        name: String(r[ni] ?? '').trim(),
        unit: ui >= 0 ? String(r[ui] ?? '').trim() : '',
        supplier: si >= 0 ? String(r[si] ?? '').trim() : '',
      });
    }
    by.get(name)!.add(code);
  }
  return { by, info, lines };
}

type Result = {
  lines: number;
  book: number;
  matched: number;
  twins: number;
  linked: number;
  taken: number;
  catalog?: { added: number; codes: number; known: number; suppliers: number };
};

export default function BarcodeImport() {
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Also add the list's other products (not in the book) as a catalogue.
  const [withCatalog, setWithCatalog] = useState(false);

  async function run(file: File) {
    setError(null);
    setResult(null);
    try {
      setBusy('ფაილს ვკითხულობ…');
      const rows = (await readXlsxFile(file)) as unknown[][];
      const { by, info, lines } = codesByName(rows);
      setBusy('ნაშთის პროდუქტებს ვკრებ…');
      const book = await bookProducts();
      // Same name in the book twice (two products): left alone.
      const byName = new Map<string, string[]>();
      for (const p of book) {
        const k = norm(p.name);
        byName.set(k, [...(byName.get(k) ?? []), p.id]);
      }
      const items: { productId: string; codes: string[] }[] = [];
      let twins = 0;
      for (const [name, ids] of byName) {
        const codes = by.get(name);
        if (!codes) continue;
        if (ids.length > 1) {
          twins++;
          continue;
        }
        items.push({ productId: ids[0], codes: [...codes] });
      }
      let linked = 0;
      let taken = 0;
      const step = 1500;
      for (let i = 0; i < items.length; i += step) {
        setBusy(`${Math.min(i + step, items.length)} / ${items.length} პროდუქტი…`);
        const r = await linkCodes(items.slice(i, i + step));
        linked += r.linked;
        taken += r.taken;
      }
      let catalog: Result['catalog'];
      if (withCatalog) {
        const rest = [...by.entries()]
          .filter(([name]) => !byName.has(name))
          .map(([name, codes]) => ({
            name: info.get(name)?.name ?? name,
            unit: info.get(name)?.unit,
            supplier: info.get(name)?.supplier,
            codes: [...codes],
          }));
        catalog = { added: 0, codes: 0, known: 0, suppliers: 0 };
        const size = 1000;
        for (let i = 0; i < rest.length; i += size) {
          setBusy(`კატალოგი: ${Math.min(i + size, rest.length)} / ${rest.length}…`);
          const r = await addCatalog(rest.slice(i, i + size));
          catalog.added += r.added;
          catalog.codes += r.codes;
          catalog.known += r.known;
          catalog.suppliers += r.suppliers;
        }
      }
      setResult({ lines, book: book.length, matched: items.length, twins, linked, taken, catalog });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={withCatalog}
          disabled={!!busy}
          onChange={(e) => setWithCatalog(e.target.checked)}
        />
        სიის დანარჩენი პროდუქტებიც (ნაშთში რომ არ არის) კატალოგში დაამატე — დასკანერებისას სახელით
        ამოვა
      </label>
      <label className="block rounded-xl border border-dashed border-accent bg-paper-sunk p-6 text-center text-sm font-semibold text-accent">
        {busy ?? '📄 აირჩიეთ Excel ფაილი'}
        <input
          type="file"
          accept=".xlsx"
          className="hidden"
          disabled={!!busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void run(f);
            e.target.value = '';
          }}
        />
      </label>
      {error && <p className="text-sm text-red-700">ვერ შესრულდა: {error}</p>}
      {result && (
        <div className="space-y-1 rounded-xl border border-rule-strong p-4 text-sm">
          <p>
            ფაილში {result.lines.toLocaleString('ka-GE')} ხაზი; ნაშთში{' '}
            {result.book.toLocaleString('ka-GE')} პროდუქტი; სახელით დაემთხვა{' '}
            {result.matched.toLocaleString('ka-GE')}.
          </p>
          <p className="font-semibold text-accent">
            ✅ მიება {result.linked.toLocaleString('ka-GE')} ახალი ბარკოდი.
          </p>
          {result.taken > 0 && (
            <p>სხვა პროდუქტზე უკვე იყო (არ შევეხე): {result.taken.toLocaleString('ka-GE')} კოდი.</p>
          )}
          {result.catalog && (
            <p className="font-semibold text-accent">
              📚 კატალოგს დაემატა {result.catalog.added.toLocaleString('ka-GE')} პროდუქტი (+
              {result.catalog.codes.toLocaleString('ka-GE')} დამატებითი კოდი); უკვე იყო:{' '}
              {result.catalog.known.toLocaleString('ka-GE')}
              {result.catalog.suppliers > 0 &&
                `; მომწოდებელი ჩაეწერა: ${result.catalog.suppliers.toLocaleString('ka-GE')}`}
              .
            </p>
          )}
          {result.twins > 0 && (
            <p>ნაშთში ერთი სახელით ორი პროდუქტია (გამოვტოვე): {result.twins}.</p>
          )}
        </div>
      )}
    </div>
  );
}
