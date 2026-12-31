import Link from 'next/link';
import { Suspense } from 'react';
import ManageNav from '@/components/manage-nav';

/** The manager's dark side menu: the same one in /manage and beside the counting screens. */
export default function SideMenu({
  platform,
  open,
  property = false,
  photos = false,
  className = '',
}: {
  platform: boolean;
  open: number;
  /** „ქონება“ is switched on for this company. */
  property?: boolean;
  /** The pages for teaching the shelf model. */
  photos?: boolean;
  className?: string;
}) {
  return (
    <aside
      className={`side-menu rounded-2xl bg-paper-sunk p-4 lg:sticky lg:top-4 lg:flex lg:h-[calc(100vh-2rem)] lg:flex-col ${className}`}
    >
      <Link href="/manage" className="mb-3 flex items-center gap-2.5 px-2 lg:mb-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/ring-clear.webp" alt="" className="brand-ring h-9 w-9 object-contain" />
        <span className="text-xl font-semibold tracking-tight">Inverse</span>
      </Link>
      <Suspense>
        <ManageNav platform={platform} open={open} property={property} photos={photos} />
      </Suspense>
    </aside>
  );
}
