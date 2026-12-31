'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/** Thin line icons, 20 px, drawn in currentColor. */
const I = {
  grid: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
  list: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  box: <path d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8" />,
  users: (
    <path d="M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM21 19v-1a4 4 0 0 0-3-3.87M16 3.13a3.5 3.5 0 0 1 0 6.75" />
  ),
  archive: <path d="M3 4h18v4H3zM5 8v12h14V8M10 12h4" />,
  building: (
    <path d="M4 21V5l8-3v19M12 8h8v13M4 21h16M8 7h.01M8 11h.01M8 15h.01M16 12h.01M16 16h.01" />
  ),
  tree: <path d="M12 3v18M12 8H6v5M12 8h6v5M6 13v3M18 13v3" />,
  cycle: <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4h-4" />,
  chat: <path d="M4 5h16v11H9l-5 4zM8 9h8M8 12h5" />,
  tag: <path d="M3 12V4h8l10 10-8 8zM7.5 7.5h.01" />,
  clock: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2" />,
  phone: (
    <path d="M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2" />
  ),
};
export function Icon({ name }: { name: keyof typeof I }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {I[name]}
    </svg>
  );
}

/** The sidebar's groups, a line and a name between them (Giorgi, 24.12). */
const GROUPS = [
  { title: '', hrefs: ['/manage', '/manage/assistant', '/manage/training'] },
  {
    title: 'აღწერა',
    hrefs: ['/manage/stocktakes', '/count', '/manage/cycles', '/manage/archive'],
  },
  {
    title: 'საწყობი',
    hrefs: ['/manage/sites', '/manage/property', '/putaway', '/manage/expiry', '/manage/labels'],
  },
  { title: 'პროდუქტები', hrefs: ['/manage/products', '/manage/names', '/manage/barcodes'] },
];

type Item = {
  href: string;
  label: string;
  icon: keyof typeof I;
  active: boolean;
  badge?: ReactNode;
};

/**
 * The manager module's menu: a left sidebar on a wide screen, a scrolling row
 * of tabs on a phone. Dark, apart from the page; the active item is solid green.
 */
export default function ManageNav({
  platform,
  open,
  property = false,
  photos = false,
}: {
  platform: boolean;
  open: number;
  property?: boolean;
  /** Teaching the shelf model: only the company that agreed to it. */
  photos?: boolean;
}) {
  const pathname = usePathname();
  const menu: Item[] = [
    {
      href: '/manage',
      label: 'მთავარი',
      icon: 'grid',
      active: pathname === '/manage' || pathname === '/manage/figures',
    },
    {
      href: '/manage/stocktakes',
      label: 'ინვენტარიზაციები',
      icon: 'list',
      // A new stocktake is made from here (the "+" button), so it lights this item.
      active:
        pathname === '/manage/stocktakes' ||
        pathname === '/manage/new' ||
        /^\/manage\/[0-9a-f-]{36}/.test(pathname),
      badge: open > 0 ? open : undefined,
    },
    {
      // The counting screens; stock opens at /stock, assets at /count.
      href: '/count',
      label: 'დათვლა',
      icon: 'phone',
      active: pathname.startsWith('/count') || pathname.startsWith('/stock'),
    },
    {
      href: '/manage/sites',
      label: 'ობიექტები',
      icon: 'box',
      active: pathname.startsWith('/manage/sites'),
    },
    ...(property
      ? [
          {
            href: '/manage/property',
            label: 'ქონება',
            icon: 'building' as const,
            active: pathname.startsWith('/manage/property'),
          },
        ]
      : []),
    {
      href: '/manage/archive',
      label: 'არქივი',
      icon: 'archive',
      active: pathname.startsWith('/manage/archive'),
    },
    {
      href: '/manage/cycles',
      label: 'ციკლები',
      icon: 'cycle',
      active: pathname.startsWith('/manage/cycles'),
    },
    {
      href: '/manage/expiry',
      label: 'ვადების პროგნოზი',
      icon: 'clock',
      active: pathname.startsWith('/manage/expiry'),
    },
    {
      // 📥 Putaway is in the counter layout; on a computer the menu stays beside it.
      href: '/putaway',
      label: 'თაროზე დადება',
      icon: 'box',
      active: pathname.startsWith('/putaway'),
    },
    {
      href: '/manage/labels',
      label: 'ეტიკეტები',
      icon: 'tag',
      active: pathname.startsWith('/manage/labels'),
    },
    {
      // Everything about one product: movement, counts, putaway, expiry, photos.
      href: '/manage/products',
      label: 'პროდუქტის ძებნა',
      icon: 'box',
      active: pathname.startsWith('/manage/products'),
    },
    {
      href: '/manage/names',
      label: 'სახელები შესამოწმებლად',
      icon: 'tag',
      active: pathname.startsWith('/manage/names'),
    },
    {
      href: '/manage/barcodes',
      label: 'მეორე ბარკოდები',
      icon: 'tag',
      active: pathname.startsWith('/manage/barcodes'),
    },
    ...(photos
      ? [
          {
            href: '/manage/training',
            label: 'ფოტოები გაწვრთნისთვის',
            icon: 'grid' as const,
            active:
              pathname.startsWith('/manage/training') || pathname.startsWith('/manage/photo-test'),
          },
        ]
      : []),
    {
      href: '/manage/assistant',
      label: 'Inverse ასისტენტი',
      icon: 'chat',
      active: pathname.startsWith('/manage/assistant'),
    },
  ];
  // Administration: people, their roles, the platform — at the bottom left.
  const admin: Item[] = [
    {
      href: '/manage/team',
      label: 'გუნდი და როლები',
      icon: 'users',
      active: pathname.startsWith('/manage/team') || pathname.startsWith('/manage/users'),
    },
    {
      href: '/manage/billing',
      label: 'გამოწერა',
      icon: 'list',
      active: pathname.startsWith('/manage/billing'),
    },
    ...(platform
      ? [
          {
            href: '/manage/platform',
            label: 'პლატფორმა',
            icon: 'building' as const,
            active:
              pathname.startsWith('/manage/platform') &&
              !pathname.startsWith('/manage/platform/tree') &&
              !pathname.startsWith('/manage/platform/billing'),
          },
          {
            href: '/manage/platform/tree',
            label: 'აპის სტრუქტურა',
            icon: 'tree' as const,
            active: pathname.startsWith('/manage/platform/tree'),
          },
          {
            href: '/manage/platform/billing',
            label: 'ინვოისები',
            icon: 'list' as const,
            active: pathname.startsWith('/manage/platform/billing'),
          },
        ]
      : []),
  ];
  const link = (l: Item) => (
    <Link
      key={l.href}
      href={l.href}
      aria-current={l.active ? 'page' : undefined}
      className={`relative flex items-center gap-3 whitespace-nowrap rounded-xl px-3 py-2 text-[15px] transition lg:py-[5px] lg:whitespace-normal lg:leading-tight ${
        l.active
          ? 'bg-[#23804f] font-semibold text-white'
          : 'text-ink-soft hover:bg-paper hover:text-ink'
      }`}
    >
      <Icon name={l.icon} />
      <span className="min-w-0 flex-1">{l.label}</span>
      {l.badge != null && (
        <span className="rounded-md bg-white px-1.5 py-0.5 text-[11px] font-bold text-[#11301f]">
          {l.badge}
        </span>
      )}
    </Link>
  );
  const heading = (t: string) => (
    <p className="px-3 text-xs font-medium uppercase tracking-wider text-ink-faint">{t}</p>
  );
  return (
    <>
      {/* Phone / tablet: one row of tabs. */}
      <nav className="flex gap-1 overflow-x-auto lg:hidden">{[...menu, ...admin].map(link)}</nav>
      {/* Desktop sidebar: the menu on top, administration at the bottom. */}
      <nav className="hidden min-h-0 content-start overflow-y-auto lg:grid lg:grid-cols-[minmax(0,1fr)] lg:gap-0.5">
        {GROUPS.map((g, i) => (
          <div
            key={g.title}
            className={`grid grid-cols-[minmax(0,1fr)] gap-0.5 ${i ? 'mt-2 border-t border-rule pt-2' : ''}`}
          >
            {g.title && heading(g.title)}
            {menu.filter((l) => g.hrefs.includes(l.href)).map(link)}
          </div>
        ))}
      </nav>
      <nav className="mt-auto hidden shrink-0 border-t border-rule pt-2.5 lg:grid lg:grid-cols-[minmax(0,1fr)] lg:gap-0.5">
        {heading('ადმინისტრაცია')}
        {admin.map(link)}
      </nav>
    </>
  );
}
