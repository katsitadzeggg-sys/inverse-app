import Link from 'next/link';

export type Mod = 'assets' | 'stock' | 'expiry';
export const MODS: { key: Mod; label: string }[] = [
  { key: 'assets', label: '🏷 ძირითადი საშუალებები' },
  { key: 'stock', label: '📦 მარაგები' },
  { key: 'expiry', label: '⏳ ვადები' },
];

/** The person's own modules; all of them when none are set. */
export const modsOf = (modules: string[] | null | undefined) => {
  const own = new Set(modules ?? ['stock', 'expiry', 'assets']);
  return MODS.filter((x) => own.has(x.key));
};

/**
 * The tabs of the counting section: what is counted, and 📥 putaway before
 * expiry. Putaway is a tab here too: it opens under the same tabs and does not
 * throw one out to the menu's own page (Giorgi, 25.12).
 */
export default function CountTabs({
  mods,
  current,
}: {
  mods: typeof MODS;
  current?: Mod | 'putaway';
}) {
  const putaway = mods.some((x) => x.key !== 'assets');
  const tabs: { key: string; label: string; href: string }[] = [
    ...mods
      .filter((x) => x.key !== 'expiry')
      .map((x) => ({ ...x, href: `${x.key === 'assets' ? '/count' : '/stock'}?m=${x.key}` })),
    ...(putaway ? [{ key: 'putaway', label: '📥 თაროზე დადება', href: '/count/putaway' }] : []),
    ...mods.filter((x) => x.key === 'expiry').map((x) => ({ ...x, href: '/stock?m=expiry' })),
  ];
  if (tabs.length < 2) return null;
  return (
    <nav className="old grid grid-cols-2 gap-2 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
      {tabs.map((x) => (
        <Link
          key={x.key}
          href={x.href}
          aria-current={x.key === current ? 'page' : undefined}
          className={`grid place-items-center rounded-control border px-2 py-3 text-center text-sm font-semibold leading-tight ${
            x.key === current
              ? 'border-match bg-match text-white'
              : 'border-rule-strong bg-paper-sunk'
          }`}
        >
          {x.label}
        </Link>
      ))}
    </nav>
  );
}
