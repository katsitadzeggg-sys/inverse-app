import Image from 'next/image';
import Link from 'next/link';
import { requireSession } from '@/lib/session';
import TopbarSlot from '@/components/topbar-slot';
import GlobalSearch from './global-search';

export const metadata = { title: 'მთავარი' };

const TILES = [
  ['stocktakes', '/manage/stocktakes', 'ინვენტარიზაციები', 'საწყობები, აქტი, გადამოწმება'],
  ['count', '/count', 'დათვლა', 'თაროს აღწერა ტელეფონით'],
  ['sites', '/manage/sites', 'ობიექტები', 'საწყობები და თაროები'],
  ['expiry', '/manage/expiry', 'ვადები', 'რას როდის გასდის ვადა'],
  ['putaway', '/putaway', 'თაროზე დადება', 'მოსული პროდუქცია'],
  ['labels', '/manage/labels', 'ეტიკეტები', 'თაროს და პროდუქტის კოდები'],
  ['assistant', '/manage/assistant', 'Inverse ასისტენტი', 'ჰკითხე შენს მონაცემებს'],
  ['team', '/manage/team', 'გუნდი', 'თანამშრომლები და როლები'],
] as const;

/**
 * The first page: pictures that open the modules, nothing is added up, so it
 * opens at once (Giorgi, 24.12). The figures are one button away.
 */
export default async function ManageHome() {
  await requireSession();
  return (
    <div className="grid gap-4">
      <TopbarSlot>
        <GlobalSearch />
      </TopbarSlot>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {TILES.map(([img, href, title, line], i) => (
          <Link
            key={href}
            href={href}
            prefetch={false}
            className="module group grid overflow-hidden rounded-2xl border border-rule bg-paper-sunk transition hover:-translate-y-0.5"
          >
            <Image
              src={`/home/${img}.webp`}
              alt=""
              width={640}
              height={360}
              priority={i < 4}
              unoptimized
              className="aspect-video w-full object-cover"
            />
            <span className="border-t-4 border-[#1f7a4d] px-4 py-3">
              <span className="block text-base font-semibold leading-tight text-ink group-hover:text-accent">
                {title}
              </span>
              <span className="mt-0.5 block text-sm text-ink-soft">{line}</span>
            </span>
          </Link>
        ))}
      </div>
      <p>
        <Link
          href="/manage/figures"
          prefetch={false}
          className="inline-flex rounded-full border border-rule-strong px-4 py-2 text-sm font-medium"
        >
          📊 ციფრების ნახვა
        </Link>
      </p>
    </div>
  );
}
