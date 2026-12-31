/**
 * The app's price (Giorgi, 20.12; inverse.ge terms v1.1): 99 ₾ a month with
 * one user (the manager included), 39 ₾ for each further counter, VAT
 * included. The database (0094) keeps the price per client; these mirror it
 * for display and are tested.
 */
export const VAT_RATE = 0.18;

export type Plan = { base: number; perUser: number; included: number };
export const DEFAULT_PLAN: Plan = { base: 99, perUser: 39, included: 1 };

const round = (v: number) => Math.round(v * 100) / 100;

export function extraUsers(users: number, plan: Plan = DEFAULT_PLAN): number {
  return Math.max(0, users - plan.included);
}

export function monthlyTotal(users: number, plan: Plan = DEFAULT_PLAN): number {
  return round(plan.base + extraUsers(users, plan) * plan.perUser);
}

/** Prices include VAT: the VAT part and the amount without it. */
export function vatSplit(total: number): { net: number; vat: number } {
  const vat = round((total * VAT_RATE) / (1 + VAT_RATE));
  return { net: round(total - vat), vat };
}

export function money(v: number): string {
  return `${Number(v).toLocaleString('ka-GE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₾`;
}

const MONTHS = [
  'იანვარი',
  'თებერვალი',
  'მარტი',
  'აპრილი',
  'მაისი',
  'ივნისი',
  'ივლისი',
  'აგვისტო',
  'სექტემბერი',
  'ოქტომბერი',
  'ნოემბერი',
  'დეკემბერი',
];

/** "2027-01-01" → "იანვარი 2027". */
export function monthName(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${y}`;
}

/** First day of the month of `d`, as YYYY-MM-DD (Tbilisi calendar is fine at month scale). */
export function monthStart(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

export const STATUS: Record<string, string> = {
  issued: 'გადასახდელი',
  paid: 'გადახდილი',
  cancelled: 'გაუქმებული',
};

/**
 * Inverse's own details on the invoice (same as inverse.ge's proforma,
 * bank account given by Giorgi on 28.10.2026).
 */
export const SELLER = {
  name: 'შპს „ინვერსი“',
  taxId: '404893488',
  address: 'ქავთარაძის N1, თბილისი, საქართველო',
  phone: '+995 558 12 34 55',
  email: 'info@inverse.ge',
  bank: 'სს „საქართველოს ბანკი“',
  swift: 'BAGAGE22',
  iban: 'GE59BG0000000609287594',
} as const;

export type Invoice = {
  id: string;
  company_id: string;
  number: string;
  period: string;
  users: number;
  included_users: number;
  base_price: number;
  per_user_price: number;
  extra_users: number;
  total: number;
  currency: string;
  buyer_name: string | null;
  buyer_tax_id: string | null;
  buyer_address: string | null;
  status: 'issued' | 'paid' | 'cancelled';
  issued_at: string;
  due_date: string;
  paid_at: string | null;
  /** When it was mailed (0118); missing before that migration. */
  mailed_at?: string | null;
  mailed_to?: string | null;
};

/** The lines of an invoice: the plan, and the counters above it. */
export function invoiceRows(
  inv: Pick<Invoice, 'period' | 'included_users' | 'base_price' | 'extra_users' | 'per_user_price'>,
): { label: string; qty: number; price: number }[] {
  const month = monthName(inv.period);
  return [
    {
      label: `Inverse აპის გამოწერა — ${month} (${inv.included_users} მომხმარებელი)`,
      qty: 1,
      price: Number(inv.base_price),
    },
    ...(inv.extra_users > 0
      ? [
          {
            label: `დამატებითი მთვლელი — ${month}`,
            qty: inv.extra_users,
            price: Number(inv.per_user_price),
          },
        ]
      : []),
  ];
}

/** "2027-01-10" or a timestamp → "10.01.2027" (Tbilisi). */
export function invoiceDay(d: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d.split('-').reverse().join('.');
  const [y, m, day] = new Date(d)
    .toLocaleDateString('en-CA', { timeZone: 'Asia/Tbilisi' })
    .split('-');
  return `${day}.${m}.${y}`;
}
