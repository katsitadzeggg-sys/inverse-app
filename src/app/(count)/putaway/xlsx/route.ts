import { NextResponse } from 'next/server';
import writeXlsxFile from 'write-excel-file/node';
import { listPutaways } from '../actions';

/** 📥 Putaways as Excel: ?site=<id>&days=<n>. Same rows the screen shows (company + RLS). */
export async function GET(request: Request) {
  const p = new URL(request.url).searchParams;
  const days = Number(p.get('days')) || 1;
  const { lines, error } = await listPutaways({ siteId: p.get('site') || undefined, days });
  if (error) return new NextResponse(error, { status: 400 });

  const head = (value: string) => ({
    value,
    fontWeight: 'bold' as const,
    backgroundColor: '#EEF1F5',
  });
  const txt = (v: string | null) => ({ type: String, value: v ?? '' });
  const when = (iso: string) =>
    new Date(iso).toLocaleString('ka-GE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Tbilisi',
    });
  const data = [
    [
      'დრო',
      'საწყობი',
      'შტრიხკოდი',
      'დასახელება',
      'რაოდენობა',
      'ვადა',
      'თარო',
      'ვინ',
      'ფოტო',
      'შენიშვნა',
      'სტატუსი',
    ].map(head),
    ...lines.map((l) => [
      txt(when(l.created_at)),
      txt(l.site_name),
      txt(l.barcode),
      txt(l.product_name ?? 'ახალი პროდუქტი'),
      { type: Number, value: l.qty },
      txt(l.expiry ? l.expiry.split('-').reverse().join('.') : ''),
      txt(l.shelf),
      txt(l.who),
      l.photo_url
        ? {
            type: 'Formula' as const,
            value: `HYPERLINK("${l.photo_url}","🖼 ფოტო")`,
            color: '#2B6CB0',
          }
        : null,
      txt(l.note),
      txt(l.voided_at ? 'გაუქმებული' : ''),
    ]),
  ];
  const buffer = await writeXlsxFile(data as never, {
    buffer: true,
    sheet: 'დადება',
    columns: [
      { width: 17 },
      { width: 16 },
      { width: 16 },
      { width: 40 },
      { width: 11 },
      { width: 12 },
      { width: 9 },
      { width: 18 },
      { width: 10 },
      { width: 24 },
      { width: 12 },
    ],
  });
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(buffer as Buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="putaway-${stamp}.xlsx"; filename*=UTF-8''${encodeURIComponent(`დადება_${stamp}.xlsx`)}`,
    },
  });
}
