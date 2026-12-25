'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  ['/manage/property', 'რეესტრი'],
  ['/manage/property/map', 'რუკა'],
  ['/manage/property/events', 'მოძრაობა'],
  ['/manage/property/leases', 'იჯარა'],
  ['/manage/property/depreciation', 'ცვეთა'],
] as const;

export default function Tabs() {
  const path = usePathname();
  const on = TABS.slice(1).find(([h]) => path.startsWith(h))?.[0] ?? '/manage/property';
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <h1 className="text-xl font-semibold tracking-tight">ქონება</h1>
      <nav className="flex gap-1 overflow-x-auto">
        {TABS.map(([href, label]) => (
          <Link
            key={href}
            href={href}
            aria-current={on === href ? 'page' : undefined}
            className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm transition ${
              on === href ? 'bg-[#1f7a4d] font-semibold text-white' : 'text-ink-soft hover:bg-ink/5'
            }`}
          >
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
