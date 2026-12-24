import { NextResponse } from 'next/server';
import writeXlsxFile from 'write-excel-file/node';
import { headCell, withFilter } from '@/lib/xlsx-table';
import type { Stocktake } from '@/types/database';
import type { ReviewLine } from '@/lib/review-lines';

const RESULT = { ok: 'დაემთხვა', diff: 'დადასტურებული სხვაობა', todo: 'არ გადათვლილა' };
const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('ka-GE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Tbilisi',
      })
    : '';

/** The re-check document as a plain table: one line per product, differences first. */
export async function reviewXlsx(lines: ReviewLine[], st: Stocktake) {
  const order = { diff: 0, todo: 1, ok: 2 };
  const sorted = [...lines].sort((a, b) => order[a.status] - order[b.status]);
  const num = (v: number | null, format?: string) =>
    v == null ? null : { type: Number, value: v, ...(format ? { format } : {}) };
  const txt = (v: string) => ({ type: String, value: v });
  const cols: [string, number, (l: ReviewLine, i: number) => unknown][] = [
    ['N', 8, (_, i) => num(i + 1)],
    ['შედეგი', 24, (l) => txt(l.partly ? 'ნაწილობრივ გადათვლილი' : RESULT[l.status])],
    ['ნომენკლატურა', 42, (l) => txt(l.name)],
    ['ბარკოდი', 16, (l) => txt(l.code)],
    ['ერთ.', 7, (l) => txt(l.unit)],
    ['ნაშთი', 10, (l) => num(l.book)],
    ['I დათვლა', 10, (l) => num(l.first)],
    ['II დათვლა', 10, (l) => num(l.second)],
    ['სხვაობა', 10, (l) => num(l.partly ? null : l.diff)],
    ['ფასი', 10, (l) => num(l.cost, '0.00')],
    [
      'სხვაობის თანხა',
      14,
      (l) => (l.status === 'diff' && l.diff && l.cost ? num(l.diff * l.cost, '0.00') : null),
    ],
    ['თარო: I დათვლა', 20, (l) => txt(l.shelves1.join(', '))],
    ['თარო: II დათვლა', 20, (l) => txt(l.shelves2.join(', '))],
    ['ვინ: I დათვლა', 22, (l) => txt(l.by1.join(', '))],
    ['როდის: I დათვლა', 18, (l) => txt(when(l.at1))],
    ['ვინ: II დათვლა', 22, (l) => txt(l.by2.join(', '))],
    ['როდის: II დათვლა', 18, (l) => txt(when(l.at2))],
  ];
  const buffer = await writeXlsxFile(
    [
      cols.map(([value]) => headCell(value)),
      ...sorted.map((l, i) => cols.map(([, , cell]) => cell(l, i))),
    ] as never,
    {
      buffer: true,
      stickyRowsCount: 1,
      sheet: 'გადამოწმება',
      columns: cols.map(([, width]) => ({ width })),
    },
  );
  const name = `${st.number}_გადამოწმება.xlsx`;
  return new NextResponse(
    new Uint8Array(withFilter(new Uint8Array(buffer as Buffer), cols.length, sorted.length)),
    {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${st.number}.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
      },
    },
  );
}
