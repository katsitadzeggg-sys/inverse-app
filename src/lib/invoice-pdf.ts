import 'server-only';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import {
  SELLER,
  STATUS,
  invoiceDay,
  invoiceRows,
  money,
  monthName,
  vatSplit,
  type Invoice,
} from '@/lib/billing';

const FONT = path.join(process.cwd(), 'src/app/fonts/helvetica-neue-geo-55.woff2');
const BOLD = path.join(process.cwd(), 'src/app/fonts/helvetica-neue-geo-75.woff2');
const GREEN = '#1f7a4d';
const INK = '#17251e';
const LINE = '#d5dbe0';

/** The invoice as an A4 PDF, for the mail: the same content as /invoice/[id]. */
export function invoicePdf(inv: Invoice): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      font: FONT,
      info: { Title: `${inv.number} · Inverse`, Author: 'Inverse' },
    });
    const parts: Buffer[] = [];
    doc.on('data', (b: Buffer) => parts.push(b));
    doc.on('end', () => resolve(Buffer.concat(parts)));
    doc.on('error', reject);
    doc.registerFont('r', FONT).registerFont('b', BOLD);

    const left = 48;
    const right = doc.page.width - 48;
    const width = right - left;
    const text = (
      s: string,
      x: number,
      y: number,
      w: number,
      o: { bold?: boolean; size?: number; align?: 'left' | 'right'; color?: string } = {},
    ) => {
      doc
        .font(o.bold ? 'b' : 'r')
        .fontSize(o.size ?? 10)
        .fillColor(o.color ?? INK)
        .text(s, x, y, { width: w, align: o.align ?? 'left' });
      return doc.y;
    };
    const rule = (y: number, color = LINE, w = 0.7) =>
      doc.moveTo(left, y).lineTo(right, y).lineWidth(w).strokeColor(color).stroke();

    text('INVERSE', left, 48, 220, { bold: true, size: 20 });
    text(SELLER.name, left, 74, 220);
    text(`ინვოისი ${inv.number}`, left + 220, 50, width - 220, {
      bold: true,
      size: 15,
      align: 'right',
    });
    text(`თარიღი: ${invoiceDay(inv.issued_at)}`, left + 220, 72, width - 220, { align: 'right' });
    text(`გადახდის ვადა: ${invoiceDay(inv.due_date)}`, left + 220, 86, width - 220, {
      align: 'right',
    });
    if (inv.status !== 'issued')
      text(STATUS[inv.status]!, left + 220, 100, width - 220, {
        align: 'right',
        bold: true,
        color: GREEN,
      });
    rule(118, GREEN, 2);

    const half = width / 2 - 10;
    const block = (x: number, title: string, lines: string[]) => {
      let y = text(title, x, 134, half, { bold: true }) + 3;
      for (const l of lines) y = text(l, x, y, half) + 2;
      return y;
    };
    let y =
      Math.max(
        block(left, 'გამყიდველი', [
          SELLER.name,
          `ს/კ ${SELLER.taxId}`,
          SELLER.address,
          `${SELLER.phone} · ${SELLER.email}`,
        ]),
        block(left + half + 20, 'მყიდველი', [
          inv.buyer_name ?? '—',
          `ს/კ ${inv.buyer_tax_id ?? '—'}`,
          ...(inv.buyer_address ? [inv.buyer_address] : []),
        ]),
      ) + 18;

    // Service, quantity, price, sum.
    const col = [left, right - 240, right - 180, right - 90];
    const cell = (i: number, s: string, top: number, bold = false) =>
      text(s, col[i]!, top, (col[i + 1] ?? right) - col[i]! - (i === 0 ? 8 : 0), {
        align: i ? 'right' : 'left',
        bold,
      });
    ['მომსახურება', 'რაოდ.', 'ფასი', 'თანხა'].forEach((h, i) => cell(i, h, y, true));
    y += 18;
    rule(y - 3, '#9aa4b2');
    for (const r of invoiceRows(inv)) {
      const bottom = cell(0, r.label, y + 3);
      cell(1, String(r.qty), y + 3);
      cell(2, money(r.price), y + 3);
      cell(3, money(r.qty * r.price), y + 3);
      y = bottom + 5;
      rule(y);
    }

    const { net, vat } = vatSplit(Number(inv.total));
    y += 12;
    const total = (label: string, v: number, bold = false) => {
      text(label, right - 240, y, 140, { bold, size: bold ? 12 : 10 });
      text(money(v), right - 110, y, 110, { bold, size: bold ? 12 : 10, align: 'right' });
      y += bold ? 24 : 17;
    };
    total('დღგ-ის გარეშე', net);
    total('დღგ 18%', vat);
    doc
      .moveTo(right - 240, y - 2)
      .lineTo(right, y - 2)
      .lineWidth(1.4)
      .strokeColor(INK)
      .stroke();
    y += 5;
    total('სულ გადასახდელი', Number(inv.total), true);

    y += 16;
    const top = y;
    y = text('საბანკო რეკვიზიტები', left + 14, y + 12, width - 28, { bold: true }) + 4;
    for (const l of [
      `მიმღები: ${SELLER.name} · ს/კ ${SELLER.taxId}`,
      `ბანკი: ${SELLER.bank} · SWIFT ${SELLER.swift}`,
      `ანგარიში (IBAN): ${SELLER.iban}`,
      `დანიშნულებაში მიუთითეთ ინვოისის ნომერი: ${inv.number}`,
    ])
      y = text(l, left + 14, y, width - 28) + 3;
    doc
      .roundedRect(left, top, width, y + 9 - top, 5)
      .lineWidth(0.8)
      .strokeColor(LINE)
      .stroke();
    doc.end();
  });
}

/** Safe in every mail app: Latin letters and digits only. */
export const invoiceFile = (inv: Pick<Invoice, 'number'>) => `Inverse_${inv.number}.pdf`;
export const invoiceTitle = (inv: Pick<Invoice, 'number' | 'period'>) =>
  `ინვოისი ${inv.number} · Inverse, ${monthName(inv.period)}`;
