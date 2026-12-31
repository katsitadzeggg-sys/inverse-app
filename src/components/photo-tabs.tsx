import Link from 'next/link';

/** The two pages for teaching the shelf model, one press apart. */
export default function PhotoTabs({ at }: { at: 'training' | 'photo-test' }) {
  return (
    <nav className="flex gap-2">
      {(
        [
          ['training', '🧠 გაწვრთნისთვის'],
          ['photo-test', '🔢 დათვლის ტესტი'],
        ] as const
      ).map(([href, label]) => (
        <Link
          key={href}
          href={`/manage/${href}`}
          aria-current={at === href ? 'page' : undefined}
          className={`flex-1 rounded-control border px-3 py-3 text-center text-sm font-semibold ${
            at === href
              ? 'border-[#23804f] bg-[#23804f] text-white'
              : 'border-rule-strong bg-paper-sunk'
          }`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
