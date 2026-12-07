'use client';

import { useState, useTransition } from 'react';
import readXlsxFile from 'read-excel-file';
import { Alert } from '@/components/ui';
import { importRegister, type RegisterRow } from '../../assets-actions';

type Field =
  | 'invNo'
  | 'name'
  | 'group'
  | 'brand'
  | 'model'
  | 'serial'
  | 'room'
  | 'responsible'
  | 'qty'
  | 'value'
  | 'acquiredOn'
  | 'internalNo'
  | 'accountingNo'
  | 'oldCode'
  | 'oldResponsible'
  | 'legalEntity'
  | 'note';

// Header words seen in fixed-asset registers from Balance, FINA, 1C, Oris,
// Inverse's template and hand-made sheets. Each field takes the first header
// it matches that no field earlier in this list has taken, and that its
// `not` pattern does not match.
const GUESS: [Field, RegExp, RegExp?][] = [
  ['oldCode', /ძველი\s*კოდ|old\s*code/i],
  ['oldResponsible', /ძველი\s*პასუხ|old\s*(owner|respons)/i],
  ['internalNo', /შიდა\s*№|შიდა\s*ნომ|იზიბოქს|internal/i],
  ['accountingNo', /ბუღალტ|accounting|бух/i],
  ['invNo', /არტიკ|ეტიკეტის\s*კოდ/i, /ბუღალტ/i],
  ['invNo', /(საინვ|ინვენტ|ინვ\.?\s*№|ინვ\.|inv|инвент|tag|asset\s*(no|id))/i, /ბუღალტ/i],
  ['name', /(დასახ|სახელ|name|наимен|название|აღწერ)/i],
  ['group', /(ჯგუფ|კატეგ|სახეობ|group|categ|class|группа|категор)/i, /ძირითადი\s*კატეგ/i],
  ['brand', /(ბრენდ|მარკა|brand|make|марка)/i],
  ['model', /(მოდელ|model|модель)/i],
  ['serial', /(სერ|serial|s\/n|зав|серийн|vin|win32_bios|wmic)/i],
  ['room', /(ზონა|ოთახ|ადგილ|მდებარ|ლოკაც|სართ|room|zone|location|place|помещ|кабинет|место)/i],
  ['responsible', /(პასუხ|მატ\.?\s*პას|მფლობ|responsible|owner|custod|ответств|мол)/i],
  ['qty', /(რაოდ|ცალ|qty|quant|кол-?во|количест)/i],
  ['value', /(ღირებ|ფასი|ნარჩ|საბალანსო|value|cost|cтоим|стоим)/i, /დასაწყის/i],
  ['acquiredOn', /(შეძენ|შესყიდ|acqui|purchase|дата\s*приоб)/i],
  ['legalEntity', /(იურიდ|კომპანია|legal|company|юр\.?\s*лиц)/i],
  ['note', /(შენიშვ|note|comment|примеч)/i],
];

const LABELS: Record<Field, string> = {
  invNo: 'ეტიკეტის კოდი *',
  name: 'დასახელება *',
  group: 'ჯგუფი',
  brand: 'ბრენდი',
  model: 'მოდელი',
  serial: 'სერიული № / VIN',
  room: 'ზონა / ოთახი',
  responsible: 'პასუხისმგებელი',
  qty: 'რაოდენობა',
  value: 'ღირებულება',
  acquiredOn: 'შეძენის თარიღი',
  internalNo: 'კომპანიის შიდა №',
  accountingNo: 'ბუღალტრული საინვენტარო №',
  oldCode: 'ძველი კოდი',
  oldResponsible: 'ძველი პასუხისმგებელი',
  legalEntity: 'იურიდიული პირი',
  note: 'შენიშვნა',
};
const FIELDS = Object.keys(LABELS) as Field[];

/** Header → column of each field (−1: none). */
function guessColumns(header: string[]): Record<Field, number> {
  const out = Object.fromEntries(FIELDS.map((f) => [f, -1])) as Record<Field, number>;
  const taken = new Set<number>();
  for (const [f, re, not] of GUESS) {
    if (out[f] >= 0) continue;
    const i = header.findIndex((c, j) => !taken.has(j) && re.test(c) && !(not && not.test(c)));
    if (i >= 0) {
      out[f] = i;
      taken.add(i);
    }
  }
  return out;
}

/** 15.03.2025, 2025-03-15 or an Excel date → YYYY-MM-DD. */
function isoDate(v: string): string {
  const s = v.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
}

function parseCsv(text: string): string[][] {
  const first = text.split('\n')[0];
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => l.split(sep).map((c) => c.replace(/^"|"$/g, '').trim()));
}

const num = (v: string) =>
  Number(
    String(v ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  );

/** Excel or CSV → register lines; the columns are guessed and can be changed. */
export default function RegisterImport({ stocktakeId }: { stocktakeId: string }) {
  const [table, setTable] = useState<string[][] | null>(null);
  const [headerRow, setHeaderRow] = useState(0);
  const [map, setMap] = useState<Record<Field, number>>(guessColumns([]));
  const [msg, setMsg] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [pending, start] = useTransition();

  async function load(file: File) {
    setMsg(null);
    let rows: string[][];
    try {
      rows = /\.(xlsx|xlsm)$/i.test(file.name)
        ? (await readXlsxFile(file)).map((r) =>
            r.map((c) =>
              c == null ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c),
            ),
          )
        : parseCsv(await file.text());
    } catch {
      setTable(null);
      setMsg({
        tone: 'error',
        text: 'ფაილი ვერ წავიკითხე. გახსენი Excel-ში, შეინახე (Save) და თავიდან აირჩიე — ან ატვირთე CSV-ად.',
      });
      return;
    }
    const h = Math.max(
      0,
      rows
        .slice(0, 10)
        .findIndex(
          (r) =>
            r.some((c) => /არტიკ|ინვ|inv|инв|tag|კოდ/i.test(c)) &&
            r.some((c) => /დასახ|name|наимен/i.test(c)),
        ),
    );
    const guess = guessColumns(rows[h] ?? []);
    setTable(rows);
    setHeaderRow(h);
    setMap(guess);
  }

  const header = table?.[headerRow] ?? [];
  const body = table ? table.slice(headerRow + 1).filter((r) => r.some((c) => c !== '')) : [];
  const cell = (r: string[], f: Field) => (map[f] >= 0 ? (r[map[f]] ?? '').trim() : '');
  // Columns no field took: kept as extra fields (warranty, supplier, …).
  const used = new Set(Object.values(map).filter((i) => i >= 0));
  const extraCols = header
    .map((h, i) => ({ h: String(h ?? '').trim(), i }))
    .filter((c) => c.h && !used.has(c.i) && !/^get-wmiobject|^wmic/i.test(c.h));
  const extraOf = (r: string[]) => {
    const o: Record<string, string> = {};
    for (const c of extraCols) {
      const v = String(r[c.i] ?? '').trim();
      if (v) o[c.h.slice(0, 60)] = v.slice(0, 300);
    }
    return o;
  };
  const preview: RegisterRow[] = body.map((r) => ({
    invNo: cell(r, 'invNo'),
    name: cell(r, 'name'),
    room: cell(r, 'room'),
    responsible: cell(r, 'responsible'),
    value: cell(r, 'value') ? num(cell(r, 'value')) : null,
    serial: cell(r, 'serial'),
    group: cell(r, 'group'),
    brand: cell(r, 'brand'),
    model: cell(r, 'model'),
    qty: cell(r, 'qty') ? num(cell(r, 'qty')) : null,
    acquiredOn: isoDate(cell(r, 'acquiredOn')),
    internalNo: cell(r, 'internalNo'),
    accountingNo: cell(r, 'accountingNo'),
    oldCode: cell(r, 'oldCode'),
    oldResponsible: cell(r, 'oldResponsible'),
    legalEntity: cell(r, 'legalEntity'),
    note: cell(r, 'note'),
    extra: extraOf(r),
  }));
  const valid = preview.filter((r) => r.invNo);

  return (
    <div className="grid gap-4">
      <label className="grid cursor-pointer gap-2 rounded-control border-2 border-dashed border-rule-strong p-6 text-center">
        <span className="text-base font-semibold">📄 აირჩიე რეესტრის Excel ან CSV</span>
        <span className="text-sm text-ink-faint">
          საჭიროა: ეტიკეტის კოდი, დასახელება, ზონა, პასუხისმგებელი. სასურველია: ჯგუფი, ბრენდი,
          მოდელი, სერიული, რაოდენობა.
        </span>
        <input
          type="file"
          accept=".xlsx,.xlsm,.csv,.txt"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && load(e.target.files[0])}
        />
      </label>

      <a href="/templates/registri-shabloni.xlsx" download className="text-sm underline">
        ⬇ შაბლონი (Excel) — ნიმუშით და ინსტრუქციით
      </a>

      {table && (
        <>
          <div className="grid gap-2 rounded-control border border-rule/70 p-4">
            <p className="text-sm font-semibold">სვეტები</p>
            {FIELDS.map((f) => (
              <label key={f} className="grid grid-cols-[9rem_1fr] items-center gap-2 text-sm">
                <span>{LABELS[f]}</span>
                <select
                  value={map[f]}
                  onChange={(e) => setMap({ ...map, [f]: Number(e.target.value) })}
                  className="rounded-control border border-rule-strong bg-paper-sunk px-2 py-1.5"
                >
                  <option value={-1}>—</option>
                  {header.map((c, i) => (
                    <option key={i} value={i}>
                      {c || `სვეტი ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {extraCols.length > 0 && (
              <p className="text-sm text-ink-soft">
                ➕ დამატებით ველებად შეინახება: {extraCols.map((c) => c.h).join(', ')}
              </p>
            )}
          </div>

          <div className="overflow-x-auto rounded-control border border-rule/70">
            <table className="w-full text-sm">
              <thead className="bg-paper-sunk text-left">
                <tr>
                  <th className="p-2">კოდი</th>
                  <th className="p-2">დასახელება</th>
                  <th className="p-2">ზონა</th>
                  <th className="p-2">პასუხისმგ.</th>
                  <th className="p-2 text-right">რაოდ.</th>
                </tr>
              </thead>
              <tbody>
                {preview.slice(0, 8).map((r, i) => (
                  <tr key={i} className="border-t border-rule/60">
                    <td className={`p-2 ${r.invNo ? '' : 'text-mismatch'}`}>{r.invNo || '?'}</td>
                    <td className="p-2">{r.name}</td>
                    <td className="p-2">{r.room}</td>
                    <td className="p-2">{r.responsible}</td>
                    <td className="p-2 text-right">{r.qty ?? 1}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="p-2 text-xs text-ink-faint">
              სულ {body.length} ხაზი, აქედან სწორი {valid.length}.
            </p>
          </div>

          <button
            type="button"
            disabled={pending || !valid.length}
            onClick={() =>
              start(async () => {
                const res = await importRegister(stocktakeId, valid);
                setMsg(
                  res.error
                    ? { tone: 'error', text: res.error }
                    : { tone: 'info', text: res.notice ?? 'ჩაიტვირთა' },
                );
              })
            }
            className="rounded-control bg-ink px-4 py-4 text-base font-semibold text-paper disabled:opacity-50"
          >
            {pending ? 'იტვირთება…' : `რეესტრის ჩატვირთვა (${valid.length})`}
          </button>
        </>
      )}

      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </div>
  );
}
