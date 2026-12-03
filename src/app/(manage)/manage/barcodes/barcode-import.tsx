'use client';

import { useState } from 'react';
import readXlsxFile from 'read-excel-file';
import { linkBarcodeGroups, type LinkResult } from './actions';

const CODE = /(შტრიხ|ბარკოდ|barcode|ean|штрих)/i;
const NAME = /(ნომენკლ|დასახ|სახელ|name|наимен|номенкл)/i;

/** Rows → groups of codes that share a name (one product, several barcodes). */
function groupsFrom(rows: unknown[][]): { groups: string[][]; lines: number } {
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
    const name = String(r[ni] ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    if (!code || !name) continue;
    lines++;
    if (!by.has(name)) by.set(name, new Set());
    by.get(name)!.add(code);
  }
  return { groups: [...by.values()].filter((s) => s.size > 1).map((s) => [...s]), lines };
}

export default function BarcodeImport() {
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<(LinkResult & { groups: number; lines: number }) | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  async function run(file: File) {
    setError(null);
    setResult(null);
    try {
      setBusy('ფაილს ვკითხულობ…');
      const rows = (await readXlsxFile(file)) as unknown[][];
      const { groups, lines } = groupsFrom(rows);
      const total: LinkResult = { linked: 0, conflicts: [], unknown: 0, done: 0 };
      const step = 1500;
      for (let i = 0; i < groups.length; i += step) {
        setBusy(`${Math.min(i + step, groups.length)} / ${groups.length} ჯგუფი…`);
        const r = await linkBarcodeGroups(groups.slice(i, i + step));
        total.linked += r.linked;
        total.unknown += r.unknown;
        total.done += r.done;
        total.conflicts.push(...r.conflicts);
      }
      setResult({ ...total, groups: groups.length, lines });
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
        <div className="space-y-2 rounded-xl border border-rule-strong p-4 text-sm">
          <p>
            ფაილში {result.lines.toLocaleString('ka-GE')} ხაზი;{' '}
            {result.groups.toLocaleString('ka-GE')} დასახელებას აქვს 2+ ბარკოდი.
          </p>
          <p className="font-semibold text-accent">
            ✅ მიება {result.linked.toLocaleString('ka-GE')} მეორე ბარკოდი.
          </p>
          <p>უკვე იყო: {result.done.toLocaleString('ka-GE')} ჯგუფი.</p>
          <p>ბაზაში არცერთი კოდი არ არის: {result.unknown.toLocaleString('ka-GE')} ჯგუფი.</p>
          {result.conflicts.length > 0 && (
            <div>
              <p className="font-semibold">
                ⚠ კოდები სხვადასხვა პროდუქტზეა (არ შევეხე): {result.conflicts.length}
              </p>
              <ul className="mt-1 list-disc pl-5 text-xs">
                {result.conflicts.slice(0, 50).map((c, i) => (
                  <li key={i}>
                    {c.codes.join(', ')} → {c.products.join(' / ')}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
