import 'server-only';
import { SELLER, invoiceDay, money, monthName, type Invoice } from '@/lib/billing';
import { invoiceFile, invoicePdf, invoiceTitle } from '@/lib/invoice-pdf';
import { sendMail } from '@/lib/mail';
import { APP_URL } from '@/lib/site-url';

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** One invoice to the client's address, with the PDF attached. False: not sent. */
export async function mailInvoice(inv: Invoice, to: string): Promise<boolean> {
  const month = monthName(inv.period);
  const sum = money(Number(inv.total));
  const due = invoiceDay(inv.due_date);
  const link = `${APP_URL}/invoice/${inv.id}`;
  const text = [
    'გამარჯობა,',
    '',
    `გიგზავნით Inverse აპის გამოწერის ინვოისს: ${month}.`,
    `ინვოისი: ${inv.number}`,
    `თანხა: ${sum} (დღგ-ის ჩათვლით)`,
    `გადახდის ვადა: ${due}`,
    '',
    `ანგარიში: ${SELLER.iban}, ${SELLER.bank}`,
    `მიმღები: ${SELLER.name}, ს/კ ${SELLER.taxId}`,
    `დანიშნულება: ${inv.number}`,
    '',
    `ინვოისი აპში: ${link}`,
    `კითხვის შემთხვევაში მოგვწერეთ: ${SELLER.email}, ${SELLER.phone}`,
    '',
    'Inverse',
  ].join('\n');
  const row = (k: string, v: string) =>
    `<tr><td style="padding:5px 16px 5px 0;color:#64748b">${k}</td><td style="padding:5px 0;font-weight:bold">${esc(v)}</td></tr>`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#17251e;max-width:560px">
<p>გამარჯობა,</p>
<p>გიგზავნით Inverse აპის გამოწერის ინვოისს: <b>${month}</b>. PDF თანდართულია.</p>
<table style="border-collapse:collapse;font-size:15px">${row('ინვოისი', inv.number)}${row('თანხა', `${sum} (დღგ-ის ჩათვლით)`)}${row('გადახდის ვადა', due)}${row('ანგარიში', SELLER.iban)}${row('მიმღები', `${SELLER.name}, ს/კ ${SELLER.taxId}`)}${row('დანიშნულება', inv.number)}</table>
<p style="margin:22px 0"><a href="${link}" style="display:inline-block;background:#1f7a4d;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">ინვოისის ნახვა აპში</a></p>
<p style="color:#64748b;font-size:13px">კითხვის შემთხვევაში მოგვწერეთ: ${SELLER.email}, ${SELLER.phone}<br>Inverse · inverse.ge</p></div>`;
  let content: Buffer;
  try {
    content = await invoicePdf(inv);
  } catch (e) {
    console.error('invoice pdf failed', inv.number, e);
    return false;
  }
  return sendMail(to, invoiceTitle(inv), text, html, [
    { filename: invoiceFile(inv), content, contentType: 'application/pdf' },
  ]);
}
