import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireSession } from '@/lib/session';
import { loadManagerChrome } from '@/lib/manager-chrome';
import SideMenu from '@/components/side-menu';
import { Bell, ProfileMenu } from '@/components/manage-topbar';
import FormHelpers from '@/components/form-helpers';

export const metadata = { title: 'მართვა' };

/**
 * The manager module, in a classic admin layout: a sidebar with the menu on
 * top and administration at the bottom left; a top bar with the
 * notifications bell and the profile menu (profile, light/dark, sign-out).
 * The one search across the system lives on the dashboard, not here.
 * Owners and admins only.
 */
export default async function ManageLayout({ children }: LayoutProps<'/'>) {
  const session = await requireSession();
  if (session.profile.role !== 'owner' && session.profile.role !== 'admin') redirect('/count');
  const { platform, open, property, photos, notes, person } = await loadManagerChrome(session);
  const theme = (await cookies()).get('inv_theme')?.value === 'dark' ? 'dark' : 'light';

  return (
    <div
      data-manage-root
      className={`theme-light ${theme === 'dark' ? 'theme-dark' : ''} min-h-full bg-paper p-3 lg:p-4`}
    >
      <FormHelpers />
      <div className="mx-auto grid max-w-[1600px] gap-4 lg:grid-cols-[17rem_1fr] lg:gap-5">
        <SideMenu platform={platform} open={open} property={property} photos={photos} />

        <div className="grid min-w-0 content-start gap-4 lg:gap-5">
          <header className="flex flex-wrap items-center gap-3 rounded-2xl bg-paper-sunk px-4 py-3">
            {/* On a phone the page's own part takes the whole width, under the bell. */}
            <div
              id="topbar-slot"
              className="flex min-w-0 flex-1 flex-wrap items-center gap-3 max-sm:order-last max-sm:basis-full max-sm:empty:hidden"
            />
            <div className="ml-auto flex items-center gap-2">
              <Bell notes={notes} />
              <ProfileMenu {...person} theme={theme} />
            </div>
          </header>
          <main className="min-w-0">{children}</main>
        </div>
      </div>
    </div>
  );
}
