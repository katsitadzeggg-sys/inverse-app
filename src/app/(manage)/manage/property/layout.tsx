import { propertySession } from './load';
import Tabs from './tabs';

export const metadata = { title: 'ქონება' };

/** „ქონება“: the register, its map, events, leases and depreciation under one row of tabs. */
export default async function PropertyLayout({ children }: LayoutProps<'/manage/property'>) {
  await propertySession();
  return (
    <div className="grid gap-4 rounded-2xl bg-paper-sunk p-4 sm:p-5">
      <Tabs />
      {children}
    </div>
  );
}
