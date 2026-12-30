import { shelfName } from '@/lib/shelf-name';
import { NextResponse } from 'next/server';
import writeXlsxFile from 'write-excel-file/node';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import type { Stocktake } from '@/types/database';
import { stockActData, unitWord } from '@/lib/stock-act';
import { loadFullAct } from '@/lib/full-act';
import { actSummary, actWork } from '@/lib/act-summary';
import { headCell, withFilter } from '@/lib/xlsx-table';
import { loadReview } from '@/lib/review-doc';
import { reviewXlsx } from './review';
import { fullXlsx } from './full';
import { actDate } from '../act-signatures';

/**
 * The stock act as a plain table in Balance's column order (first row =
 * headers, then one line per product), so it can be read into Balance's
 * inventory document or checked in Excel. ?only=diff — differences only.
 */
export async function GET(request: Request, { params }: RouteContext<'/manage/[id]/act/xlsx'>) {
  const { id } = await params;
  await requireSession();
  const only = new URL(request.url).searchParams.get('only');
  const onlyDiff = only === 'diff';
  const supabase = await createClient();
  const { data: st } = await supabase
    .from('stocktakes')
    .select('*')
    .eq('id', id)
    .maybeSingle<Stocktake>();
  if (!st) return new NextResponse('Not found', { status: 404 });

  // The whole count with its forms, as in the act (Giorgi, 30.12).
  if (st.form_kind === 'review' && only === 'full') {
    const name = `${st.branch ?? st.number}_სრული აღწერა.xlsx`;
    return new NextResponse(
      new Uint8Array(await fullXlsx(await loadFullAct(supabase, st, unitWord))),
      {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${st.number}.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
        },
      },
    );
  }
  if (st.form_kind === 'review') return reviewXlsx(await loadReview(supabase, st), st);

  const act0 = await stockActData(supabase, id);
  const { lines: act, hasCost } = act0;
  const summary = actSummary(act0, await actWork(supabase, id, act0.forms));
  const all = act.map((l) => ({
    ...l,
    shelves: l.shelves.map((s) => ({ ...s, code: shelfName(st.branch, s.code) })),
  }));
  const lines = onlyDiff ? all.filter((l) => l.diff !== 0) : all;
  const headers = [
    'N',
    'სერიული ნომერი',
    'ნომენკლატურა',
    'ჯგუფი',
    'ბარკოდი',
    'ერთ.',
    'თარო',
    'თაროს ფოტო',
    ...(hasCost ? ['ფასი'] : []),
    'ფაქტ. რაოდენობა',
    'ბუღალტრული ნაშთი',
    'სხვაობა (რაოდ.)',
    ...(hasCost ? ['სხვაობის თანხა'] : []),
    'ფოტო (პოზიცია)',
    'ფოტოთი შემოწმება',
    'დათვლის დრო',
    'კომენტარები',
  ];
  const when = (iso?: string | null) =>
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
  // Quantities as plain numbers (no Balance-style 0.0000).
  const num = (v: number, format?: string) => ({
    type: Number,
    value: v,
    ...(format ? { format } : {}),
  });
  const txt = (v: string) => ({ type: String, value: v });
  // A clickable link to the shelf page with its photos/videos (sign-in needed).
  const origin = new URL(request.url).origin;
  const mediaCell = (
    shelves: { id: string; code: string; media: number; photos: number; videos: number }[],
  ) => {
    const withMedia = shelves.filter((s) => s.media > 0);
    if (!withMedia.length) return null;
    const s = withMedia[0];
    const more = withMedia.length > 1 ? ` (+${withMedia.length - 1} თარო)` : '';
    return {
      type: 'Formula' as const,
      value: `HYPERLINK("${origin}/count/${id}/${s.id}/done","📷 ${s.code} · ${[s.photos ? `${s.photos} ფოტო` : '', s.videos ? `${s.videos} ვიდეო` : ''].filter(Boolean).join(' · ')}${more}")`,
      color: '#2B6CB0',
    };
  };
  const data = [
    headers.map(headCell),
    ...lines.map((l) => [
      num(l.n),
      txt(l.sku),
      txt(l.name),
      txt(l.group),
      txt(l.barcode),
      txt(l.unit),
      txt(l.shelves.map((sh) => sh.code).join(', ')),
      mediaCell(l.shelves),
      ...(hasCost ? [l.cost != null ? num(l.cost, '0.00') : null] : []),
      num(l.counted),
      num(l.book),
      num(l.diff),
      ...(hasCost ? [l.cost != null && l.diff ? num(l.diff * l.cost, '0.00') : null] : []),
      l.photo
        ? { type: 'Formula' as const, value: `HYPERLINK("${l.photo}","🖼 ფოტო")`, color: '#2B6CB0' }
        : null,
      l.photoCheck
        ? {
            type: String,
            value:
              l.photoCheck.status === 'match'
                ? `✓ ემთხვევა (${l.photoCheck.detected})`
                : `⚠ ფოტოზე ${l.photoCheck.detected}`,
            color: l.photoCheck.status === 'match' ? '#2F855A' : '#B7791F',
          }
        : null,
      txt(when(l.countedAt)),
      txt(l.comment),
    ]),
  ];
  // Every shelf with its photos/videos, one link each, on a sheet of its own:
  // a product on several shelves has room for one link in its line.
  const seenShelf = new Map<string, (typeof lines)[number]['shelves'][number]>();
  for (const l of lines) for (const sh of l.shelves) if (sh.media) seenShelf.set(sh.id, sh);
  const links = [...seenShelf.values()].sort((a, b) =>
    a.code.localeCompare(b.code, 'ka', { numeric: true }),
  );
  const columns = [
    { width: 8 },
    { width: 16 },
    { width: 40 },
    { width: 18 },
    { width: 16 },
    { width: 9 },
    { width: 14 },
    { width: 24 },
    ...(hasCost ? [{ width: 11 }] : []),
    { width: 15 },
    { width: 16 },
    { width: 14 },
    ...(hasCost ? [{ width: 14 }] : []),
    { width: 14 },
    { width: 20 },
    { width: 19 },
    { width: 24 },
  ];
  // The act in words, with the place for signatures: a sheet to print.
  const words = (v: string, x: object = {}) => [
    {
      ...txt(v),
      wrap: true,
      alignVertical: 'top',
      height: Math.ceil(v.length / 85) * 17 + 4,
      ...x,
    },
  ];
  const place = [st.client_name ?? st.name, st.branch, st.address].filter(Boolean).join(' · ');
  const text = [
    words(`ინვენტარიზაციის აქტი № ${st.number}`, { fontWeight: 'bold', fontSize: 14, height: 26 }),
    words(place, { fontWeight: 'bold' }),
    [null],
    ...summary.map((p) => words(p)),
    [null],
    ...[
      'საწყობზე პასუხისმგებელი',
      'ინვენტარიზაციის სპეციალისტი',
      'კომისიის წევრი',
      'კომისიის წევრი',
      'კომისიის წევრი',
    ].map((who, i) =>
      words(`${i + 1}. ${who}   სახელი, გვარი: ____________________   ხელმოწერა: ______________`, {
        height: 34,
      }),
    ),
    words(`თარიღი: ${actDate(st.closed_at)}`, { height: 24 }),
  ];
  const file = (await writeXlsxFile(
    [
      data,
      text,
      [
        [headCell('თარო'), headCell('ფოტო / ვიდეო')],
        ...links.map((s) => [txt(s.code), mediaCell([s])]),
      ],
    ] as never,
    {
      buffer: true,
      sheets: ['ინვენტარიზაცია', 'აქტის შინაარსი', 'თაროების ფოტო'],
      columns: [columns, [{ width: 95 }], [{ width: 18 }, { width: 34 }]],
      stickyRowsCount: 1,
    } as never,
  )) as unknown as Buffer;
  const buffer = withFilter(new Uint8Array(file), columns.length, lines.length);
  const name = `${st.number}_ინვენტარიზაცია${onlyDiff ? '_სხვაობები' : ''}.xlsx`;
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${st.number}.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
}
