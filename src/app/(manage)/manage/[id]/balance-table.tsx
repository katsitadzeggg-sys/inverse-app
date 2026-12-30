import { LinePhoto, ShelfMediaLinks } from './media-links';
import { initials } from '@/lib/pool-lines';
import type { ActLine } from '@/lib/stock-act';

// Quantities without Balance's trailing zeros: 3, 2.5, -10.
const q4 = (n: number) =>
  Number(n).toLocaleString('en-US', { maximumFractionDigits: 3, useGrouping: false });
const money = (n: number) =>
  n.toLocaleString('ka-GE', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

/**
 * The count in Balance's table layout (article, name, group, barcode, unit,
 * book, difference, counted, price, shelf with photo links, comment) and a
 * totals row. Used on the act page and, opened, on the stocktake page.
 */
export default function BalanceTable({
  id,
  lines,
  hasCost,
  scroll = false,
}: {
  id: string;
  lines: ActLine[];
  hasCost: boolean;
  /** In a box of its own height with the header row kept on top. */
  scroll?: boolean;
}) {
  const t = { book: 0, diff: 0, counted: 0, sum: 0 };
  for (const l of lines) {
    t.book += l.book;
    t.diff += l.diff;
    t.counted += l.counted;
    t.sum += l.diff * (l.cost ?? 0);
  }
  // Every shelf with photos/videos, once, for the line under the totals.
  const seen = new Map<
    string,
    { id: string; code: string; media: number; photos: number; videos: number }
  >();
  for (const l of lines) for (const sh of l.shelves) if (sh.media) seen.set(sh.id, sh);
  const shelves = [...seen.values()].sort((a, b) =>
    a.code.localeCompare(b.code, 'ka', { numeric: true }),
  );
  const th =
    'border-b border-r border-[#c5ccd6] px-1 py-1.5 text-[0.92em] font-normal leading-tight text-[#4a5568] last:border-r-0';
  const td =
    'border-b border-r border-[#e2e6ec] px-1 py-1 leading-tight [overflow-wrap:anywhere] last:border-r-0';
  // Fixed widths, so every column is on the screen and on one A4 page across
  // (Giorgi, 24.12). Links to photos, the hour of the
  // count, group, unit and article do not print: a product takes one line on paper.
  const cols: [number, boolean?][] = [
    [32], // N
    [102, true], // article
    [212], // name
    [78, true], // group
    [102], // barcode; on paper also the article when it differs
    [44, true], // unit
    [64], // shelf
    ...(hasCost ? ([[52]] as [number][]) : []), // price
    [76], // counted
    [76], // book
    [62], // difference
    ...(hasCost ? ([[66]] as [number][]) : []), // its amount
    [44, true], // photo
    [74, true], // photo check
    [58, true], // time
    [86], // comment
  ];
  const wide = cols.reduce((a, [w]) => a + w, 0);
  return (
    <div
      className={`border-y border-[#c5ccd6] bg-white text-[11.5px] text-[#1a202c] ${scroll ? 'max-h-[70vh] overflow-auto' : 'overflow-x-auto'}`}
    >
      <table className="w-full min-w-[1080px] table-fixed border-collapse">
        <colgroup>
          {cols.map(([w, screen], i) => (
            <col
              key={i}
              style={{ width: `${(w / wide) * 100}%` }}
              className={screen ? 'print:hidden' : i === 2 ? 'print:!w-[34%]' : ''}
            />
          ))}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-[#eef1f5] text-left">
          <tr>
            <th className={`${th} text-center`}>N</th>
            <th className={`${th} print:hidden`}>სერიული ნომერი</th>
            <th className={th}>ნომენკლატურა</th>
            <th className={`${th} print:hidden`}>ჯგუფი</th>
            <th className={th}>
              ბარკოდი<span className="hidden print:inline"> / სერიული №</span>
            </th>
            <th className={`${th} print:hidden`}>ერთ.</th>
            <th className={th}>თარო</th>
            {hasCost && <th className={`${th} text-right`}>ფასი</th>}
            <th className={`${th} text-right`}>ფაქტ. რაოდენობა</th>
            <th className={`${th} text-right`}>ბუღალტრული ნაშთი</th>
            <th className={`${th} text-right`}>სხვაობა (რაოდ.)</th>
            {hasCost && <th className={`${th} text-right`}>სხვაობის თანხა</th>}
            <th className={`${th} print:hidden`}>ფოტო</th>
            <th className={`${th} print:hidden`}>ფოტოთი შემოწმება</th>
            <th className={`${th} print:hidden`}>დათვლის დრო</th>
            <th className={th}>კომენტარები</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.n} className="break-inside-avoid even:bg-[#fafbfc]">
              <td className={`${td} text-center text-[#718096]`}>{l.n}</td>
              <td className={`${td} tabular-nums print:hidden`}>{l.sku}</td>
              <td className={td}>{l.name}</td>
              <td className={`${td} text-[#4a5568] print:hidden`}>{l.group}</td>
              <td className={`${td} tabular-nums`}>
                {l.barcode}
                {l.sku && l.sku !== l.barcode && (
                  <span className="hidden print:inline">
                    {l.barcode ? ' / ' : ''}
                    {l.sku}
                  </span>
                )}
              </td>
              <td className={`${td} print:hidden`}>{l.unit}</td>
              <td className={td}>{l.shelves.map((sh) => sh.code).join(', ')}</td>
              {hasCost && (
                <td className={`${td} text-right tabular-nums`}>
                  {l.cost != null ? money(l.cost) : ''}
                </td>
              )}
              <td className={`${td} text-right font-semibold tabular-nums`}>
                {q4(l.counted)}
                {/* The unit column does not print: a unit other than pieces goes here. */}
                {l.unit && !/^ც(ალი)?\.?$/.test(l.unit.trim()) && (
                  <span className="hidden font-normal print:inline"> {l.unit}</span>
                )}
                {/* Counted N times in the cycle; orange when the counts differ. */}
                {(l.times ?? 1) > 1 && (
                  <sup
                    className={`ml-0.5 text-[10px] ${l.differ ? 'text-review' : 'text-ink-faint'}`}
                    title={l.differ ? 'დათვლები განსხვავდება' : `${l.times}-ჯერ დათვლილი`}
                  >
                    {l.times}
                  </sup>
                )}
                {l.checkedBy && (
                  <sup
                    className="ml-0.5 text-[10px] text-match"
                    title={`გადაამოწმა: ${l.checkedBy}`}
                  >
                    {initials(l.checkedBy)}
                  </sup>
                )}
              </td>
              <td className={`${td} text-right tabular-nums`}>
                {q4(l.book)}
                {l.wholeWarehouse && (
                  <span className="block text-[10px] text-[#718096]">მთელ საწყობში</span>
                )}
              </td>
              <td
                className={`${td} text-right tabular-nums ${l.diff < 0 ? 'text-[#c53030]' : l.diff > 0 ? 'text-[#2b6cb0]' : 'text-[#a0aec0]'}`}
              >
                {q4(l.diff)}
              </td>
              {hasCost && (
                <td className={`${td} text-right tabular-nums`}>
                  {l.diff && l.cost != null ? money(l.diff * l.cost) : ''}
                </td>
              )}
              {/* The photo taken of this very product (separate from the shelf's photos). */}
              <td className={`${td} text-center print:hidden`}>
                {l.photo && <LinePhoto urls={[l.photo, ...(l.morePhotos ?? [])]} name={l.name} />}
              </td>
              {/* What the shelf's photo check saw (last check of each shelf). */}
              <td className={`${td} print:hidden`}>
                {l.photoCheck && <PhotoCheck pc={l.photoCheck} />}
              </td>
              <td className={`${td} tabular-nums text-[#4a5568] print:hidden`}>
                {l.countedAt
                  ? new Date(l.countedAt).toLocaleString('ka-GE', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'Asia/Tbilisi',
                    })
                  : ''}
              </td>
              <td className={`${td} text-[#4a5568]`}>{l.comment}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-[#eef1f5] font-semibold">
          <tr>
            <td className={td} colSpan={2}>
              სულ
            </td>
            <td className={`${td} print:hidden`} />
            <td className={`${td} print:hidden`} />
            <td className={td} />
            <td className={`${td} print:hidden`} />
            <td className={td} />
            {hasCost && <td className={td} />}
            <td className={`${td} text-right tabular-nums`}>{q4(t.counted)}</td>
            <td className={`${td} text-right tabular-nums`}>{q4(t.book)}</td>
            <td className={`${td} text-right tabular-nums`}>{q4(t.diff)}</td>
            {hasCost && <td className={`${td} text-right tabular-nums`}>{money(t.sum)}</td>}
            <td className={`${td} print:hidden`} />
            <td className={`${td} print:hidden`} />
            <td className={`${td} print:hidden`} />
            <td className={td} />
          </tr>
          {shelves.length > 0 && (
            <tr className="print:hidden">
              <td className={`${td} font-normal`} colSpan={cols.length}>
                <span className="mr-2 text-[#4a5568]">თაროების ფოტო/ვიდეო:</span>
                <span className="inline-flex flex-wrap gap-x-4 gap-y-0.5">
                  <ShelfMediaLinks stocktakeId={id} shelves={shelves} />
                </span>
              </td>
            </tr>
          )}
        </tfoot>
      </table>
    </div>
  );
}

/** The photo check's word on one line: agrees (green) or how many it saw (amber). */
function PhotoCheck({ pc }: { pc: NonNullable<ActLine['photoCheck']> }) {
  if (pc.status === 'match')
    return <span className="text-[#2f855a]">✓ ემთხვევა ({q4(pc.detected)})</span>;
  return (
    <span className="text-[#b7791f]">
      ⚠ ფოტოზე {q4(pc.detected)}
      {pc.status === 'unknown' ? ' · გაურკვეველი' : ''}
    </span>
  );
}
