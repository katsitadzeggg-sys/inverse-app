'use client';

import { SHELF_HINT, shelfOdd } from '@/lib/shelf-code';
import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import readXlsxFile, { readSheetNames } from 'read-excel-file';
import { classify, guessLocation, readPrices, type Sheet } from '@/lib/expiry-sheets';
import { Alert } from '@/components/ui';
import { parseDate } from '@/lib/expiry';
import {
  bookOverlap,
  importBook,
  previewBookNames,
  spreadBook,
  type BookRow,
  type NameChange,
} from '../../actions';

type Field =
  | 'barcode'
  | 'barcode2'
  | 'code'
  | 'name'
  | 'location'
  | 'qty'
  | 'unit'
  | 'cost'
  | 'expiry'
  | 'group'
  | 'altName'
  | 'brand'
  | 'supplier';

// Header words seen in exports from Balance, FINA, 1C and hand-made sheets.
const GUESS: Record<Field, RegExp> = {
  barcode: /(შტრიხ|ბარკოდ|barcode|штрих|ean|gtin)/i,
  barcode2:
    /((შტრიხ|ბარკოდ|barcode|штрих|ean).*(2|მეორე|დამატ|alt|second|доп)|(მეორე|დამატებით|alt|second|доп).*(შტრიხ|ბარკოდ|barcode|штрих|ean))/i,
  code: /(კოდ|code|sku|არტიკ|артикул|код)/i,
  name: /(დასახ|სახელ|name|наимен|название|პროდუქ|საქონ)/i,
  location: /(თარო|ადგილ|ლოკაც|უჯრ|location|shelf|bin|ячейк|место)/i,
  qty: /(ნაშთ|რაოდ|qty|quant|кол|остат|balance)/i,
  unit: /(ერთეულ|ზომის|unit|uom|ед\.?\s*изм|единиц)/i,
  cost: /(ფასი|თვითღ|ღირებ|cost|price|цена|себест)/i,
  expiry: /(ვადა|ვარგ|expir|exp\b|best before|срок|годен)/i,
  group: /(ჯგუფ|კატეგ|group|categ|группа|категор)/i,
  // Only a column named just "ნომენკლატურა" (1C names many "… (ნომენკლატურა)").
  altName: /^\s*(ნომენკლატურა|ნომენკლატურის დასახელება|nomenclature)\s*$/i,
  brand: /(მწარმოებ|ბრენდ|brand|manufactur|maker|производ|бренд)/i,
  supplier: /(მომწოდ|supplier|vendor|поставщ)/i,
};

const LABELS: Record<Field, string> = {
  name: 'დასახელება',
  barcode: 'შტრიხკოდი *',
  barcode2: 'მეორე შტრიხკოდი',
  location: 'თაროს ნომერი',
  qty: 'ნაშთი *',
  unit: 'ზომის ერთეული',
  code: 'შიდა კოდი / არტიკული',
  cost: 'ერთეულის ფასი',
  expiry: 'ვარგისიანობის ვადა',
  group: 'ჯგუფი',
  altName: 'ნომენკლატურა (სახელი პროგრამაში)',
  brand: 'მწარმოებელი',
  supplier: 'მომწოდებელი',
};

function parseCsv(text: string): string[][] {
  const sep =
    (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0)
      ? ';'
      : ',';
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

export default function BookImport({
  stocktakeId,
  expiry = false,
  children,
  cardClass = '',
  replace = false,
  place = '',
  template = true,
  onDone,
}: {
  stocktakeId: string;
  expiry?: boolean;
  /** Shown in the card above the button (title, template link). */
  children?: ReactNode;
  cardClass?: string;
  /** A balance is loaded already: the button says "new". */
  replace?: boolean;
  /** The stocktake's branch or warehouse: picks its column in a report with one column per location. */
  place?: string;
  /** The template's link under the button; false where it stands elsewhere. */
  template?: boolean;
  /** After a book is loaded: a list of books shown beside reads itself again. */
  onDone?: () => void;
}) {
  const [table, setTable] = useState<string[][] | null>(null);
  const [headerRow, setHeaderRow] = useState(0);
  const [map, setMap] = useState<Record<Field, number>>({
    barcode: -1,
    barcode2: -1,
    altName: -1,
    brand: -1,
    supplier: -1,
    code: -1,
    name: -1,
    location: -1,
    qty: -1,
    unit: -1,
    cost: -1,
    expiry: -1,
    group: -1,
  });
  const [msg, setMsg] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [done, setDone] = useState<{
    lines: number;
    created: number;
    shelves: number;
    renamed?: number;
    renamedExamples?: { from: string; to: string }[];
    file?: string;
    notice?: string;
    warn?: string;
  } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const [fileName, setFileName] = useState<string | null>(null);
  // A workbook with several sheets: which one is read.
  const [file, setFile] = useState<File | null>(null);
  const [sheets, setSheets] = useState<string[]>([]);
  const [sheet, setSheet] = useState<string | null>(null);
  // Columns that are each one location's quantity (a report of all branches).
  const [locCols, setLocCols] = useState<number[]>([]);
  // The sheet has no price: unit prices by barcode/name from another sheet of the file.
  const [prices, setPrices] = useState<{ sheet: string; map: Map<string, number> } | null>(null);
  // Few products in common with this warehouse: asked once before loading.
  const [foreign, setForeign] = useState<{ common: number; total: number } | null>(null);
  // Names the file would change (16.12): shown before loading; the manager
  // chooses names too, or quantities only.
  const [names, setNames] = useState<{
    renames: number;
    others: number;
    suppliers: number;
    examples: NameChange[];
  } | null>(null);

  async function load(file: File, sheetName?: string) {
    setMsg(null);
    setDone(null);
    setForeign(null);
    setNames(null);
    setFileName(file.name);
    let rows: string[][];
    if (/\.xls$/i.test(file.name)) {
      setMsg({
        tone: 'error',
        text: 'ეს ძველი .xls ფორმატია — Excel-ში გახსენი და შეინახე როგორც .xlsx (File → Save As → Excel Workbook), მერე ატვირთე.',
      });
      return;
    }
    try {
      if (/\.(xlsx|xlsm)$/i.test(file.name)) {
        // A date cell comes as a Date at UTC midnight: keep it as YYYY-MM-DD.
        const names = await readSheetNames(file);
        setFile(file);
        setSheets(names);
        const pick = sheetName ?? names[0];
        setSheet(pick);
        rows = (await readXlsxFile(file, { sheet: pick })).map((r) =>
          r.map((c) =>
            c == null ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c),
          ),
        );
      } else {
        rows = parseCsv(await file.text());
      }
    } catch {
      setTable(null);
      setMsg({
        tone: 'error',
        text: 'ფაილი ვერ წავიკითხე. გახსენი Excel-ში, შეინახე (Save) და თავიდან აირჩიე — ან ატვირთე CSV-ად.',
      });
      return;
    }
    // The header is the first row in the top ten that names a code and a quantity.
    // A report with one column per location may name no quantity at all: then
    // the first row that names a code or barcode.
    const named = (r: string[]) => r.some((c) => GUESS.code.test(c) || GUESS.barcode.test(c));
    const withQty = rows
      .slice(0, 10)
      .findIndex((r) => named(r) && r.some((c) => GUESS.qty.test(c)));
    const h = Math.max(0, withQty >= 0 ? withQty : rows.slice(0, 15).findIndex(named));
    const header = rows[h] ?? [];
    const guess = Object.fromEntries(
      (Object.keys(GUESS) as Field[]).map((f) => [
        f,
        header.findIndex(
          (c) =>
            GUESS[f].test(c) &&
            // "შტრიხკოდი" also contains "კოდ": a barcode column is not the article code;
            // and the main barcode is not the second one.
            !(f === 'code' && GUESS.barcode.test(c)) &&
            !(f === 'barcode' && GUESS.barcode2.test(c)) &&
            // "ერთეულის ფასი" (unit price) is the price, not the unit of measure.
            !(f === 'unit' && GUESS.cost.test(c)) &&
            // "ვადაგასული (…)" is an expired-goods warehouse's quantity, not a date.
            !(f === 'expiry' && /ვადაგასულ|expired|просроч/i.test(c)),
        ),
      ]),
    ) as Record<Field, number>;
    // 1C/Balance name the product column "ნომენკლატურა"; other columns
    // carry it in brackets ("თაროები (ნომენკლატურა)").
    if (guess.name < 0) {
      const exact = header.findIndex((c) => /^\s*ნომენკლატურა\s*$/.test(c));
      guess.name = exact >= 0 ? exact : header.findIndex((c) => /^\s*ნომენკლ/.test(c));
    }
    // In 1C/Balance exports the real product group is "კატეგორია (ნომენკლატურა)";
    // "ჯგუფი" there is the purchase group (Giorgi, 04.12).
    {
      const cat = header.findIndex((c) => /^\s*კატეგორია(\s|\(|$)/i.test(c));
      if (cat >= 0) guess.group = cat;
    }
    // One column is the name or the accounting name, not both.
    if (guess.altName === guess.name) guess.altName = -1;
    // Location columns: unnamed by any field, numbers below, not a total/code/shelf.
    const body0 = rows.slice(h + 1, h + 400);
    const isNum = (c: string) => c !== '' && /^-?[\d\s]+([.,]\d+)?$/.test(c);
    const used = new Set(Object.values(guess).filter((i) => i >= 0));
    const locs = header
      .map((_, i) => i)
      .filter(
        (i) =>
          !used.has(i) &&
          header[i].trim() !== '' &&
          !/^(სულ|ჯამი|total|n|№|#)$/i.test(header[i].trim()) &&
          !/კოდი|თარო|sku|id\b|ერთეულ|რეზერვ/i.test(header[i]) &&
          rows.slice(h + 1).some((r) => isNum(r[i] ?? '')) &&
          // A sub-header row ("საბოლოო ნაშთი") under the names is allowed.
          body0.filter((r) => (r[i] ?? '') !== '' && !isNum(r[i] ?? '')).length <= 2,
      );
    if (guess.qty < 0 && locs.length) {
      const hit = place
        ? guessLocation(
            place,
            locs.map((i) => header[i]),
          )
        : null;
      if (hit) guess.qty = locs[locs.map((i) => header[i]).indexOf(hit)];
    }
    // A value added by hand next to the report: a column with no header and numbers.
    if (guess.cost < 0) {
      const i = header.findIndex(
        (c, k) => c.trim() === '' && k > 0 && body0.some((r) => isNum(r[k] ?? '')),
      );
      if (i >= 0) guess.cost = i;
    }
    setLocCols(locs);
    setPrices(null);
    if (guess.cost < 0 && /\.(xlsx|xlsm)$/i.test(file.name)) {
      const pick = sheetName ?? (await readSheetNames(file))[0];
      for (const n of (await readSheetNames(file)).filter((x) => x !== pick)) {
        try {
          const sh: Sheet = {
            name: n,
            rows: (await readXlsxFile(file, { sheet: n })) as Sheet['rows'],
          };
          if (classify(sh).kind !== 'prices') continue;
          const m = readPrices(sh);
          if (m.size) {
            setPrices({ sheet: n, map: m });
            break;
          }
        } catch {
          // A sheet that cannot be read is skipped.
        }
      }
    }
    setTable(rows);
    setHeaderRow(h);
    setMap(guess);
  }

  const header = table?.[headerRow] ?? [];
  const body = table ? table.slice(headerRow + 1).filter((r) => r.some((c) => c !== '')) : [];
  const cell = (r: string[], f: Field) => (map[f] >= 0 ? (r[map[f]] ?? '') : '');
  const preview: BookRow[] = body.map((r) => ({
    barcode: cell(r, 'barcode'),
    // A number is never a unit of measure (a price column picked by mistake).
    unit: /^[\d.,\s]+$/.test(cell(r, 'unit')) ? '' : cell(r, 'unit'),
    code: map.code >= 0 ? (r[map.code] ?? '') : '',
    name: map.name >= 0 ? (r[map.name] ?? '') : '',
    location: map.location >= 0 ? (r[map.location] ?? '') : '',
    // In a report of all locations an empty cell means "not here", not zero.
    qty:
      map.qty >= 0 && !(locCols.includes(map.qty) && (r[map.qty] ?? '') === '')
        ? num(r[map.qty])
        : NaN,
    // Empty = keep the last known price; "0" or a dash = no price (overwrites).
    cost:
      map.cost >= 0
        ? (r[map.cost] ?? '').trim() !== ''
          ? /^[-–—]+$/.test((r[map.cost] ?? '').trim())
            ? 0
            : num(r[map.cost])
          : null
        : (prices?.map.get(cell(r, 'barcode').trim()) ??
          prices?.map.get((map.name >= 0 ? (r[map.name] ?? '') : '').trim()) ??
          null),
    expiry: expiry && map.expiry >= 0 ? parseDate(r[map.expiry]) : null,
    group: cell(r, 'group'),
    barcode2: cell(r, 'barcode2'),
    altName: cell(r, 'altName'),
    brand: cell(r, 'brand'),
    supplier: cell(r, 'supplier'),
  }));
  const valid = preview.filter(
    (r) => (r.code.trim() || r.barcode.trim()) && Number.isFinite(r.qty),
  );

  // What the file holds, at a glance (instead of its lines).
  const sum = (() => {
    const skus = new Set<string>();
    const shelves = new Set<string>();
    const seen = new Set<string>();
    let qty = 0;
    let money = 0;
    const miss = {
      name: 0,
      barcode: 0,
      cost: 0,
      group: 0,
      shelf: 0,
      badQty: 0,
      neg: 0,
      zero: 0,
      dup: 0,
      second: 0,
      odd: 0,
    };
    const oddShelves = new Set<string>();
    for (const r of preview) {
      if (!Number.isFinite(r.qty)) {
        miss.badQty += 1;
        continue;
      }
      if (!(r.code.trim() || r.barcode.trim())) continue;
      const key = r.barcode.trim() || r.code.trim();
      skus.add(key);
      const loc = r.location.trim();
      if (loc && !/^(0+|[-–—]+)$/.test(loc)) {
        shelves.add(loc);
        if (shelfOdd(loc)) oddShelves.add(loc);
      } else miss.shelf += 1;
      const k2 = `${key}|${loc}|${r.expiry ?? ''}`;
      if (seen.has(k2)) miss.dup += 1;
      seen.add(k2);
      qty += r.qty;
      if (r.cost != null && Number.isFinite(r.cost)) money += r.qty * r.cost;
      else miss.cost += 1;
      if (!r.name.trim()) miss.name += 1;
      if (!r.barcode.trim()) miss.barcode += 1;
      if (!(r.group ?? '').trim()) miss.group += 1;
      if (r.qty < 0) miss.neg += 1;
      if (r.qty === 0) miss.zero += 1;
      if ((r.barcode2 ?? '').trim()) miss.second += 1;
    }
    miss.odd = oddShelves.size;
    return {
      skus: skus.size,
      shelves: shelves.size,
      qty,
      money,
      miss,
      oddSample: [...oddShelves].slice(0, 5),
    };
  })();
  // One column feeds one field: two fields on the same column is a wrong match.
  const clash = (Object.keys(LABELS) as Field[])
    .filter((f) => map[f] >= 0 && (expiry || f !== 'expiry'))
    .reduce((m, f) => m.set(map[f], [...(m.get(map[f]) ?? []), f]), new Map<number, Field[]>());
  const clashes = [...clash.entries()].filter(([, fs]) => fs.length > 1);
  // The barcode and the quantity are the key (Giorgi, 04.12); the rest is extra.
  const required: Field[] = ['barcode', 'qty'];
  const lacking = required.filter((f) => map[f] < 0 && !(f === 'barcode' && map.code >= 0));
  const n = (v: number) => v.toLocaleString('ka-GE', { maximumFractionDigits: 2 });
  // A field empty on every line is said once below, not as a warning per field.
  const total = valid.length;
  const allEmpty = (c: number, mapped = true) => mapped && total > 0 && c >= total;
  const emptyCols = (
    [
      ['დასახელება', allEmpty(sum.miss.name)],
      ['ფასი', allEmpty(sum.miss.cost, map.cost >= 0)],
      ['ჯგუფი', allEmpty(sum.miss.group, map.group >= 0)],
      ['თარო', allEmpty(sum.miss.shelf, map.location >= 0)],
    ] as [string, boolean][]
  )
    .filter(([, e]) => e)
    .map(([k]) => k);
  const warn: [number, string, 'error' | 'warn'][] = (
    [
      [sum.miss.badQty, 'ხაზი ნაშთის გარეშე / არარიცხვითი ნაშთით — არ ჩაიტვირთება', 'error'],
      // Every line on one shelf: almost surely not the shelf column.
      [
        map.location >= 0 && sum.shelves === 1 && valid.length > 20 ? valid.length : 0,
        'ყველა ხაზი ერთ თაროზეა — ალბათ სხვა სვეტი აირჩა თაროდ. თუ თაროები ფაილში არ გაქვს, „თაროს ნომერი“ ქვემოთ „—“-ზე დააყენე',
        'error',
      ],
      [allEmpty(sum.miss.name) ? 0 : sum.miss.name, 'დასახელების გარეშე', 'warn'],
      [map.barcode >= 0 ? sum.miss.barcode : 0, 'შტრიხკოდის გარეშე (კოდით ჩაიტვირთება)', 'warn'],
      [
        map.cost >= 0 && !allEmpty(sum.miss.cost) ? sum.miss.cost : 0,
        'ფასის გარეშე (დარჩება ბოლო ცნობილი ფასი)',
        'warn',
      ],
      [map.group >= 0 && !allEmpty(sum.miss.group) ? sum.miss.group : 0, 'ჯგუფის გარეშე', 'warn'],
      [
        map.location >= 0 && !allEmpty(sum.miss.shelf) ? sum.miss.shelf : 0,
        'თაროს გარეშე (მთელ ობიექტს შეედარება)',
        'warn',
      ],
      [
        map.location >= 0 ? sum.miss.odd : 0,
        `თარო სხვა ფორმით (მაგ. ${sum.oddSample.join(', ')}) — ${SHELF_HINT}. ჩაიტვირთება, როგორც წერია`,
        'warn',
      ],
      [sum.miss.neg, 'უარყოფითი ნაშთით', 'warn'],
      [sum.miss.zero, 'ნულოვანი ნაშთით', 'warn'],
      [sum.miss.dup, 'განმეორებადი (იგივე კოდი იმავე თაროზე — შეიკრიბება)', 'warn'],
    ] as [number, string, 'error' | 'warn'][]
  ).filter(([c]) => c > 0);

  // The card holds the button; what the file holds opens full width below
  // the row of cards (the parent grid gives it all columns).
  function run(mode?: 'update' | 'keep') {
    start(async () => {
      // Another warehouse's file? Compare with what this one knows.
      if (!foreign) {
        const codes = valid.map((r) => r.barcode.trim() || r.code.trim()).slice(0, 3000);
        const o = await bookOverlap(stocktakeId, codes);
        const total = new Set(codes).size;
        if (o.known > 20 && total > 20 && o.common / total < 0.3) {
          setForeign({ common: o.common, total });
          return;
        }
      }
      // Names it would change: asked once, before anything is loaded.
      if (!mode) {
        const agg = { renames: 0, others: 0, suppliers: 0, examples: [] as NameChange[] };
        for (let i = 0; i < valid.length; i += 2000) {
          setMsg({
            tone: 'info',
            text: `სახელებს ვადარებ… ${Math.min(i + 2000, valid.length)} / ${valid.length}`,
          });
          const p = await previewBookNames(
            valid.slice(i, i + 2000).map((r) => ({
              code: r.code,
              barcode: r.barcode,
              name: r.name,
              altName: r.altName,
              supplier: r.supplier,
            })),
          );
          if (p.error) break;
          agg.renames += p.renames;
          agg.others += p.others;
          agg.suppliers += p.suppliers;
          for (const x of p.examples) if (agg.examples.length < 40) agg.examples.push(x);
        }
        setMsg(null);
        if (agg.others > 0) {
          setNames(agg);
          return;
        }
      }
      const uploadId = crypto.randomUUID();
      // Sent in parts of 1 000 rows: a big file does not fit in one request.
      const PART = 1000;
      let lines = 0;
      let created = 0;
      let shelves = 0;
      let renamed = 0;
      const renamedExamples: { from: string; to: string }[] = [];
      for (let i = 0; i < valid.length; i += PART) {
        setMsg({
          tone: 'info',
          text: `იტვირთება… ${Math.min(i + PART, valid.length)} / ${valid.length}`,
        });
        const res = await importBook(
          stocktakeId,
          valid.slice(i, i + PART),
          i > 0,
          mode ?? 'update',
          uploadId,
        );
        if (res.error) {
          setMsg({
            tone: 'error',
            text: `${res.error} (ჩაიტვირთა ${i} ხაზი ${valid.length}-დან — ფაილი თავიდან ატვირთე)`,
          });
          return;
        }
        lines += res.lines ?? 0;
        created += res.created ?? 0;
        shelves += res.shelves ?? 0;
        renamed += res.renamed ?? 0;
        for (const x of res.renamedExamples ?? [])
          if (renamedExamples.length < 8) renamedExamples.push(x);
      }
      // The same balance to the other open stocktakes of the warehouse.
      const spread = await spreadBook(stocktakeId, fileName ?? undefined);
      setMsg(null);
      // The preview and its button go away: the same file is not loaded twice.
      setTable(null);
      setForeign(null);
      setNames(null);
      setDone({
        lines,
        created,
        shelves,
        renamed,
        renamedExamples,
        file: fileName ?? undefined,
        ...spread,
      });
      onDone?.();
      router.refresh();
    });
  }

  return (
    <>
      <section className={cardClass}>
        {children}
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#1f7a4d] px-4 py-3 text-base font-semibold text-white hover:bg-[#155c39]">
          📂 {replace ? 'ახალი ნაშთის ატვირთვა' : 'ნაშთის ატვირთვა'}
          <input
            type="file"
            accept=".xlsx,.xlsm,.csv,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) load(f);
            }}
          />
        </label>
        {template && (
          <a
            href="/templates/nashti-shabloni.xlsx"
            download
            className="text-center text-sm text-[#1f7a4d] underline decoration-dotted"
          >
            ⬇ შაბლონის ჩამოტვირთვა
          </a>
        )}
      </section>
      {(table || done || msg) && (
        <div className="order-last grid gap-4 lg:col-span-3">
          {table && (
            <>
              {prices && map.cost < 0 && (
                <p className="text-sm text-ink-soft">
                  💰 ფასი აღებულია ფურცლიდან „{prices.sheet}“ (შტრიხკოდით ან დასახელებით).
                </p>
              )}
              {(sheets.length > 1 || locCols.length > 1) && (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  {sheets.length > 1 && (
                    <label className="flex items-center gap-2">
                      ფურცელი
                      <select
                        value={sheet ?? ''}
                        onChange={(e) => file && load(file, e.target.value)}
                        className="rounded-control border border-rule-strong bg-paper-sunk px-2 py-1.5"
                      >
                        {sheets.map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {locCols.length > 1 && (
                    <label className="flex items-center gap-2">
                      ლოკაციის ნაშთი
                      <select
                        value={map.qty}
                        onChange={(e) => setMap({ ...map, qty: Number(e.target.value) })}
                        className="rounded-control border border-rule-strong bg-paper-sunk px-2 py-1.5"
                      >
                        <option value={-1}>— აირჩიე —</option>
                        {locCols.map((i) => (
                          <option key={i} value={i}>
                            {header[i]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}
              {/* What the file holds: counts, shelves and what is missing. */}
              <div className="grid gap-2 rounded-xl border border-rule/70 p-3">
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {(
                    [
                      [
                        'ხაზი',
                        `${valid.length}${valid.length !== body.length ? ` / ${body.length}` : ''}`,
                      ],
                      ['SKU', n(sum.skus)],
                      ['ჯამური ნაშთი', n(Math.round(sum.qty))],
                      ['თარო', map.location >= 0 ? n(sum.shelves) : '—'],
                      ...(map.cost >= 0 || prices
                        ? [['თანხა', `${n(Math.round(sum.money))} ₾`]]
                        : []),
                      ...(map.barcode2 >= 0 ? [['მეორე შტრიხკოდი', n(sum.miss.second)]] : []),
                    ] as [string, string][]
                  ).map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-paper-sunk px-2.5 py-1.5">
                      <p className="truncate text-[11px] text-ink-faint">{k}</p>
                      <p className="whitespace-nowrap text-base font-semibold tabular-nums">{v}</p>
                    </div>
                  ))}
                </div>
                {clashes.map(([col, fs]) => (
                  <p key={col} className="text-sm font-semibold text-mismatch">
                    ✗ ერთი სვეტი „{header[col] || `სვეტი ${col + 1}`}“ მიბმულია რამდენიმე ველზე:{' '}
                    {fs.map((f) => LABELS[f].replace(' *', '')).join(', ')} — ქვემოთ გაასწორე.
                  </p>
                ))}
                {lacking.length > 0 && (
                  <p className="text-sm font-semibold text-mismatch">
                    ✗ ვერ ვიპოვე სვეტი: {lacking.map((f) => LABELS[f].replace(' *', '')).join(', ')}{' '}
                    — მიუთითე ქვემოთ.
                  </p>
                )}
                {emptyCols.length > 0 && (
                  <p className="text-sm text-ink-soft">
                    ფაილში ცარიელია: {emptyCols.join(', ')}
                    {emptyCols.includes('ფასი') ? ' — დარჩება ბოლო ცნობილი ფასი' : ''}
                    {emptyCols.includes('დასახელება')
                      ? '. დასახელება აპში არსებულ პროდუქტებს უკვე აქვს'
                      : ''}
                    .
                  </p>
                )}
                {warn.length === 0 && lacking.length === 0 ? (
                  <p className="text-sm text-match">✓ ინფორმაცია სრულია.</p>
                ) : (
                  <ul className="grid gap-1 text-sm">
                    {warn.map(([c, t, tone]) => (
                      <li key={t} className={tone === 'error' ? 'text-mismatch' : 'text-review'}>
                        ⚠ {t}: <b className="tabular-nums">{n(c)}</b>
                      </li>
                    ))}
                  </ul>
                )}
                {(['location', 'group', 'cost', 'barcode2'] as Field[])
                  .filter((f) => map[f] < 0)
                  .map((f) => LABELS[f])
                  .join(', ') && (
                  <p className="text-xs text-ink-faint">
                    ფაილში არ არის:{' '}
                    {(['location', 'group', 'cost', 'barcode2'] as Field[])
                      .filter((f) => map[f] < 0)
                      .map((f) => LABELS[f])
                      .join(', ')}{' '}
                    — ძველი მონაცემი დარჩება (ტირე ან 0 უჯრაში — გადაეწერება).
                  </p>
                )}
              </div>

              <details
                open={lacking.length > 0 || clashes.length > 0}
                className="rounded-xl border border-rule/70 px-4 py-2.5"
              >
                <summary className="cursor-pointer text-sm font-semibold">
                  სვეტები — ავტომატურად ამოცნობილი (შეცვლა)
                </summary>
                <div className="mt-3 grid gap-2">
                  {(Object.keys(LABELS) as Field[])
                    .filter((f) => expiry || f !== 'expiry')
                    .map((f) => (
                      <label
                        key={f}
                        className="grid grid-cols-[9rem_1fr] items-center gap-2 text-sm"
                      >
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
                </div>
              </details>

              <button
                type="button"
                disabled={pending || !valid.length || clashes.length > 0}
                onClick={() => run()}
                className="rounded-xl bg-[#1f7a4d] px-4 py-3 text-base font-semibold text-white hover:bg-[#155c39] disabled:opacity-50"
              >
                {pending
                  ? 'იტვირთება…'
                  : foreign
                    ? `მაინც ჩატვირთე (${valid.length})`
                    : `ნაშთის ჩატვირთვა (${valid.length})`}
              </button>
              {foreign && (
                <Alert>
                  ⚠ ეს სხვა საწყობის ნაშთს ჰგავს: ფაილის {foreign.total} პროდუქტიდან ამ საწყობში
                  მხოლოდ {foreign.common} გვხვდება (ნაშთში ან დათვლილში). შეამოწმე ფაილი — თუ
                  სწორია, დააჭირე „მაინც ჩატვირთე“.
                </Alert>
              )}
              {names && (
                <div className="grid gap-3 rounded-xl border-2 border-mismatch/60 bg-mismatch/5 p-4">
                  <p className="text-base font-semibold text-mismatch">
                    ⚠ ფაილი {names.renames} პროდუქტს სახელს შეუცვლის — {names.others} მათგანი სულ
                    სხვა პროდუქტს ჰგავს
                    {names.suppliers > 0 && `, ${names.suppliers}-ს მომწოდებელიც ეცვლება`}.
                  </p>
                  <p className="text-sm text-ink-soft">
                    შეამოწმე: შეიძლება ფაილში შტრიხკოდი სხვა პროდუქტს ეკუთვნის. თუ არ ხარ
                    დარწმუნებული, აირჩიე „მხოლოდ რაოდენობები“ — სახელები და მომწოდებლები არ
                    შეიცვლება.
                  </p>
                  <div className="max-h-72 overflow-auto rounded-lg border border-rule">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-paper-sunk text-left text-xs text-ink-faint">
                        <tr>
                          <th className="px-2 py-1">შტრიხკოდი</th>
                          <th className="px-2 py-1">ახლა</th>
                          <th className="px-2 py-1">ფაილში</th>
                        </tr>
                      </thead>
                      <tbody>
                        {names.examples.map((x) => (
                          <tr
                            key={x.code + x.to}
                            className={`border-t border-rule/60 ${x.other ? 'bg-mismatch/10' : ''}`}
                          >
                            <td className="px-2 py-1 tabular-nums text-ink-faint">{x.code}</td>
                            <td className="px-2 py-1">{x.from}</td>
                            <td
                              className={`px-2 py-1 ${x.other ? 'font-semibold text-mismatch' : ''}`}
                            >
                              {x.to}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run('keep')}
                      className="rounded-xl bg-[#1f7a4d] px-4 py-3 text-base font-semibold text-white disabled:opacity-50"
                    >
                      მხოლოდ რაოდენობები
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run('update')}
                      className="rounded-xl border border-mismatch px-4 py-3 text-base font-semibold text-mismatch disabled:opacity-50"
                    >
                      სახელებიც განახლდეს
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setNames(null)}
                      className="rounded-xl border border-rule-strong px-4 py-3 text-base"
                    >
                      გაუქმება
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {done && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#2fbf71]/40 bg-[#2fbf71]/10 px-4 py-3">
              <p className="text-base font-semibold text-[#1f7a4d]">
                ✓ ნაშთი წარმატებით ჩაიტვირთა
                {done.file && (
                  <span className="block text-xs font-normal text-ink-faint">{done.file}</span>
                )}
              </p>
              <div className="flex flex-wrap gap-2 text-center">
                {(
                  [
                    ['პოზიცია', done.lines],
                    ['ახალი პროდუქტი', done.created],
                    ['ახალი თარო', done.shelves],
                    ['სახელი განახლდა', done.renamed ?? 0],
                  ] as [string, number][]
                ).map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-paper px-3 py-1">
                    <p className="text-base font-semibold tabular-nums">
                      {v.toLocaleString('ka-GE')}
                    </p>
                    <p className="text-[11px] text-ink-faint">{k}</p>
                  </div>
                ))}
              </div>
              {done.notice && <p className="basis-full text-sm text-ink-soft">{done.notice}</p>}
              {!!done.renamedExamples?.length && (
                <details className="basis-full text-sm text-ink-soft">
                  <summary className="cursor-pointer">
                    ფაილის მიხედვით განახლებული სახელები ({done.renamed})
                  </summary>
                  <ul className="mt-1 grid gap-0.5">
                    {done.renamedExamples.map((x, i) => (
                      <li key={i}>
                        <s className="text-ink-faint">{x.from}</s> → {x.to}
                      </li>
                    ))}
                    {(done.renamed ?? 0) > done.renamedExamples.length && <li>…</li>}
                  </ul>
                </details>
              )}
              {done.warn && (
                <p className="basis-full rounded-lg border border-[#f6ad55] bg-[#fffaf0] px-3 py-2 text-sm text-[#9c4221]">
                  ⚠ {done.warn} სხვაობიანი პროდუქტები „გადასამოწმებელში“ გადავა.
                </p>
              )}
            </div>
          )}
          {msg && (
            <Alert tone={msg.tone}>
              <span className="whitespace-pre-line">{msg.text}</span>
            </Alert>
          )}
        </div>
      )}
    </>
  );
}
