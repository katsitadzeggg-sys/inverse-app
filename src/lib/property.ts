/**
 * „ქონება“ (0109): the words, categories and small sums of the fixed-asset
 * register. Depreciation itself is computed in the database only
 * (property_accrual_preview), so there is one source for the figures.
 */

export type AssetKind = 'movable' | 'immovable';
export const ASSET_KIND: Record<AssetKind, string> = { movable: 'მოძრავი', immovable: 'უძრავი' };
export const ASSET_CONDITION = {
  good: 'კარგი',
  damaged: 'დაზიანებული',
  writeoff: 'ჩამოსაწერი',
} as const;

export type Category = {
  key: string;
  label: string;
  kind: AssetKind;
  /** Least useful life in years, order №289 annex 1 (its code); null = to be set by hand. */
  years: number | null;
  code?: string;
  /** Not depreciated at all (order №289, art. 3 p. 6). */
  none?: boolean;
};

/**
 * Lives from annex 1 of the order as published by the Treasury. The order was
 * last amended on 19.10.2026 (№323): compare before the first real accrual.
 */
export const CATEGORIES: Category[] = [
  {
    key: 'computer',
    label: 'კომპიუტერი, პრინტერი, სერვერი',
    kind: 'movable',
    years: 5,
    code: '4165',
  },
  { key: 'furniture', label: 'ავეჯი', kind: 'movable', years: 10, code: '7006' },
  {
    key: 'furniture_set',
    label: 'ავეჯის გარნიტური, ხალიჩა, სარკე',
    kind: 'movable',
    years: 15,
    code: '7007',
  },
  { key: 'curtains', label: 'ფარდები', kind: 'movable', years: 4, code: '7010' },
  {
    key: 'appliance',
    label: 'კონდიციონერი, საყოფაცხოვრებო ტექნიკა',
    kind: 'movable',
    years: 10,
    code: '4180',
  },
  { key: 'tv', label: 'ტელევიზორი, რადიომიმღები', kind: 'movable', years: 10, code: '4118' },
  {
    key: 'video',
    label: 'ვიდეოკონტროლი, სტუდიის მიკროფონი',
    kind: 'movable',
    years: 8,
    code: '4117',
  },
  {
    key: 'phone',
    label: 'სატელეფონო სადგურის მოწყობილობა',
    kind: 'movable',
    years: 18,
    code: '4113',
  },
  {
    key: 'car_small',
    label: 'მსუბუქი ავტომობილი 1,8 ლ-მდე',
    kind: 'movable',
    years: 7,
    code: '5007',
  },
  {
    key: 'car',
    label: 'მსუბუქი ავტომობილი 1,8 ლ-ზე მეტი',
    kind: 'movable',
    years: 8,
    code: '5008',
  },
  { key: 'truck', label: 'სატვირთო 2 ტ-მდე', kind: 'movable', years: 6, code: '5003' },
  { key: 'generator', label: 'დიზელის გენერატორი', kind: 'movable', years: 20, code: '4005' },
  { key: 'music', label: 'მუსიკალური ინსტრუმენტი', kind: 'movable', years: 10, code: '4224' },
  { key: 'piano', label: 'როიალი, პიანინო', kind: 'movable', years: 20, code: '4223' },
  { key: 'costume', label: 'კოსტიუმები', kind: 'movable', years: 8, code: '4222' },
  { key: 'picture', label: 'ჩარჩოიანი სურათი', kind: 'movable', years: 50, code: '7009' },
  { key: 'library', label: 'საბიბლიოთეკო ფონდი', kind: 'movable', years: null, none: true },
  {
    key: 'heritage',
    label: 'ფასეულობა, მემკვიდრეობითი აქტივი',
    kind: 'movable',
    years: null,
    none: true,
  },
  {
    key: 'building_multi',
    label: 'მრავალსართულიანი კაპიტალური შენობა',
    kind: 'immovable',
    years: 100,
    code: '1000',
  },
  { key: 'building_two', label: 'ორსართულიანი შენობა', kind: 'immovable', years: 83, code: '1001' },
  { key: 'building', label: 'სხვა შენობა', kind: 'immovable', years: null },
  { key: 'structure', label: 'ნაგებობა', kind: 'immovable', years: null },
  { key: 'land', label: 'მიწა', kind: 'immovable', years: null, none: true },
  {
    key: 'unfinished',
    label: 'დაუმთავრებელი მშენებლობა',
    kind: 'immovable',
    years: null,
    none: true,
  },
  { key: 'other', label: 'სხვა (სახე მისათითებელია)', kind: 'movable', years: null },
];
const BY_KEY = new Map(CATEGORIES.map((c) => [c.key, c]));
export const categoryOf = (key: string): Category =>
  BY_KEY.get(key) ?? { key, label: key, kind: 'movable', years: null };

/** Economic events, word for word as the ministry's terms list them. */
export const EVENT_IN: Record<string, string> = {
  purchase_advance: 'შესყიდვა წინა წლების ავანსების შემცირებით',
  purchase_current: 'შესყიდვა მიმდინარე პერიოდის გადახდებით',
  barter: 'ბარტერით',
  non_operating: 'არასაოპერაციო შემოსავლებით',
  grant: 'გრანტებით',
  other_income: 'სხვა შემოსავლებით',
  own_capital: 'საკუთარი სახსრებით კაპიტალის შექმნა',
  shortage_restored: 'დანაკლისის აღდგენით',
  opening: 'საწყისი აღრიცხვა (ინვენტარიზაციით)',
  other: 'სხვა მიღებები',
};
export const EVENT_OUT: Record<string, string> = {
  sale: 'გაყიდვით',
  barter: 'ბარტერით',
  non_operating: 'არასაოპერაციო ხარჯები',
  shares: 'აქციებისა და სხვა კაპიტალის სახით',
  wages: 'ხელფასები სასაქონლო ფორმით',
  subsidy: 'სუბსიდიებით',
  grant: 'გრანტებით',
  social_aid: 'სოციალური დახმარებებით',
  shortage: 'დანაკლისით',
  other_expense: 'სხვა ხარჯებით',
  own_capital: 'საკუთარი სახსრებით კაპიტალის შექმნა',
  capital_use: 'ძირითადი კაპიტალის მოხმარება',
  goods_services: 'საქონელი და მომსახურებით',
  other: 'სხვა გასავლები',
};
export const eventLabel = (direction: 'in' | 'out', kind: string) =>
  (direction === 'in' ? EVENT_IN : EVENT_OUT)[kind] ?? kind;

/** Errors of the database functions, in Georgian. */
const ERRORS: [RegExp, string][] = [
  [/already out/, 'აქტივი უკვე გასულია.'],
  [/depreciated later/, 'ამ თარიღის შემდეგ ცვეთა უკვე დარიცხულია. ჯერ ის დარიცხვა გააუქმე.'],
  [/already leased/, 'ამ პერიოდში აქტივი უკვე გაცემულია იჯარით.'],
  [/already accrued/, 'ამ თარიღამდე ცვეთა უკვე დარიცხულია.'],
  [/too far ahead/, 'თარიღი ძალიან შორსაა მომავალში.'],
  [/not the latest/, 'უქმდება მხოლოდ ბოლო დარიცხვა.'],
  [/nothing to accrue/, 'დასარიცხი არაფერია: აქტივებს ღირებულება, ვადა ან თარიღი აკლია.'],
  [/not allowed|row-level security|permission denied/, 'მხოლოდ მენეჯერს შეუძლია.'],
  [/property_assets_company_id_inv_no_key|duplicate key/, 'ეს საინვენტარო ნომერი უკვე რეესტრშია.'],
  [/not found/, 'ვერ მოიძებნა.'],
];
export const propertyError = (message: string) =>
  ERRORS.find(([re]) => re.test(message))?.[1] ?? 'ვერ შეინახა. შეამოწმე ველები და სცადე თავიდან.';

type LeaseDates = {
  starts_on: string;
  ends_on: string;
  returned_on: string | null;
  monthly_rent: number;
};
const utc = (d: string) => new Date(`${d}T00:00:00Z`);

/**
 * Rent due from the first day up to `today` (or the end / the return): whole
 * months from the starting day, then days of the running month in proportion.
 */
export function rentDue(l: LeaseDates, today: string): number {
  const last = [l.returned_on ?? l.ends_on, l.ends_on, today].sort()[0];
  if (last < l.starts_on) return 0;
  const from = utc(l.starts_on);
  const end = utc(last);
  end.setUTCDate(end.getUTCDate() + 1); // the last day is included
  // The starting day of month n (31 → the month's last day).
  const at = (n: number) => {
    const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + n, 1));
    const days = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(from.getUTCDate(), days));
    return d;
  };
  let n = 0;
  while (at(n + 1) <= end) n++;
  const part = (end.getTime() - at(n).getTime()) / (at(n + 1).getTime() - at(n).getTime());
  return Math.round((n + part) * l.monthly_rent * 100) / 100;
}

export type LeaseState = 'future' | 'active' | 'ending' | 'expired' | 'returned';
export const LEASE_STATE: Record<LeaseState, string> = {
  future: 'ჯერ არ დაწყებულა',
  active: 'მოქმედი',
  ending: 'მთავრდება 30 დღეში',
  expired: 'ვადაგასული, არ დაბრუნებულა',
  returned: 'დაბრუნებული',
};
export function leaseState(l: LeaseDates, today: string): LeaseState {
  if (l.returned_on && l.returned_on <= today) return 'returned';
  if (l.starts_on > today) return 'future';
  if (l.ends_on < today) return 'expired';
  return (utc(l.ends_on).getTime() - utc(today).getTime()) / 864e5 <= 30 ? 'ending' : 'active';
}

/** What an asset still needs before depreciation can run; null = ready (or not depreciated). */
export function missingForDepreciation(a: {
  depreciable: boolean;
  value: number | null;
  life_months: number | null;
  start_on: string | null;
}): string | null {
  if (!a.depreciable) return null;
  const miss = [
    a.value == null && 'ღირებულება',
    !a.life_months && 'ვადა',
    !a.start_on && 'თარიღი',
  ].filter(Boolean);
  return miss.length ? miss.join(', ') : null;
}

/** Today in Tbilisi, yyyy-mm-dd. */
export const todayTbilisi = () =>
  new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tbilisi' });
/** 2026-12-26 → 26.12.2026 */
export const dmy = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('.') : '');
export const lari = (n: number | null | undefined) =>
  n == null
    ? ''
    : `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₾`;

/** A photo's name: the asset's number and the photo's own, 001_01. */
export const photoName = (invNo: string, n: number) =>
  `${invNo.trim().replace(/[\\/:*?"<>|]/g, '_')}_${String(n).padStart(2, '0')}`;
/** The number as it may stand in a stored file's name (Latin letters, digits): „001_“ or nothing. */
export const fileTag = (invNo: string | null | undefined) => {
  const t = (invNo ?? '')
    .replace(/[^A-Za-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return t ? `${t}_` : '';
};
