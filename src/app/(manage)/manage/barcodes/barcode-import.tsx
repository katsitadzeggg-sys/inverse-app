'use client';

import { useState } from 'react';
import readXlsxFile from 'read-excel-file';
import { bookProducts, linkCodes } from './actions';

const CODE = /(შტრიხ|ბარკოდ|barcode|ean|штрих)/i;
const NAME = /(ნომენკლ|დასახ|სახელ|name|наимен|номенкл)/i;

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Rows → the codes listed under each name. */
function codesByName(rows: unknown[][]): { by: Map<string, Set<string>>; lines: number } {
  const head = rows[0]?.map((c) => String(c ?? '')) ?? [];
  let ci = head.findIndex((h) => CODE.test(h));
  let ni = head.findIndex((h) => NAME.test(h));
  const start = ci >= 0 && ni >= 0 ? 1 : 0;
  if (ci < 0) ci = 0;
  if (ni < 0) ni = 1;
  const by = new Map<string, Set<string>>();
  let lines = 0;
  for (const r of rows.slice(start)) {
    const code = String(r[ci] ?? '').trim();
    const name = norm(String(r[ni] ?? ''));
    if (!code || !name) continue;
    lines++;
    if (!by.has(name)) by.set(name, new Set());
    by.get(name)!.add(code);
  }
  return { by, lines };
}

type Result = {
  lines: number;
  book: number;
  matched: number;
  twins: number;
  linked: number;
  taken: number;
};

export default function BarcodeImport() {
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(file: File) {
    setError(null);
    setResult(null);
    try {
      setBusy('ფაილს ვკითხულობ…');
      const rows = (await readXlsxFile(file)) as unknown[][];
      const { by, lines } = codesByName(rows);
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
      setResult({ lines, book: book.length, matched: items.length, twins, linked, taken });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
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
          {result.twins > 0 && (
            <p>ნაშთში ერთი სახელით ორი პროდუქტია (გამოვტოვე): {result.twins}.</p>
          )}
        </div>
      )}
    </div>
  );
}
