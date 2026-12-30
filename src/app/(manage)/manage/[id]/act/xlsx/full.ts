import writeXlsxFile from 'write-excel-file/node';
import { headCell, withFilter } from '@/lib/xlsx-table';
import type { FullLine } from '@/lib/full-act';

const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('ka-GE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'Asia/Tbilisi',
      })
    : '';

/** The whole count as the act's annex has it: the same lines, columns and order (Giorgi, 30.12). */
export async function fullXlsx(lines: FullLine[]): Promise<Uint8Array> {
  const num = (v: number | null, format?: string) =>
    v == null ? null : { type: Number, value: v, ...(format ? { format } : {}) };
  const txt = (v: string) => ({ type: String, value: v });
  const cols: [string, number, (l: FullLine, i: number) => unknown][] = [
    ['N', 8, (_, i) => num(i + 1)],
    ['ნომენკლატურა', 44, (l) => txt(l.name)],
    ['ბარკოდი', 16, (l) => txt(l.code)],
    ['ერთ.', 7, (l) => txt(l.unit)],
    ['თარო', 18, (l) => txt(l.shelf ?? '')],
    ['თარიღი', 12, (l) => txt(day(l.at))],
    ['ბუღალტრული ნაშთი', 18, (l) => num(l.book)],
    ['ფაქტიური ნაშთი', 16, (l) => num(l.fact)],
    ['სხვაობა', 11, (l) => num(l.diff)],
    ['ფასი ₾', 10, (l) => num(l.cost, '0.00')],
    ['თანხა ₾', 12, (l) => (l.diff && l.cost ? num(l.diff * l.cost, '0.00') : null)],
    [
      'როგორ დაითვალა',
      24,
      (l) =>
        txt([l.missed && 'გამორჩენილი', l.again && 'გადამოწმებული'].filter(Boolean).join(', ')),
    ],
  ];
  const buffer = await writeXlsxFile(
    [
      cols.map(([value]) => headCell(value)),
      ...lines.map((l, i) => cols.map(([, , cell]) => cell(l, i))),
    ] as never,
    {
      buffer: true,
      stickyRowsCount: 1,
      sheet: 'სრული აღწერა',
      columns: cols.map(([, width]) => ({ width })),
    },
  );
  return new Uint8Array(withFilter(new Uint8Array(buffer as Buffer), cols.length, lines.length));
}
