import FormHelpers from '@/components/form-helpers';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { requireSession } from '@/lib/session';
import OutboxStatus from '@/components/outbox-status';
import { Bell, ProfileMenu } from '@/components/manage-topbar';
import SideMenu from '@/components/side-menu';
import { loadManagerChrome } from '@/lib/manager-chrome';
import SwRegister from '@/components/sw-register';

export const metadata = { title: 'დათვლა' };

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#f3f5f4',
};

/**
 * The counter's phone screen: one column, big targets, Georgian only.
 * A manager on a computer also gets the manager's side menu and top bar
 * (Giorgi, 24.12); on a phone, and for a counter, nothing is added.
 */
export default async function CountLayout({ children }: LayoutProps<'/'>) {
  const session = await requireSession();
  const { profile, company } = session;
  const manager = profile.role === 'owner' || profile.role === 'admin';
  // Which counter app: fixed assets (/count, green) or stock (/stock, orange).
  const app = (await cookies()).get('inv_app')?.value === 'stock' ? 'stock' : 'assets';
  const chrome = manager ? await loadManagerChrome(session) : null;
  const home = app === 'stock' ? '/stock' : '/count';

  return (
    <div
      data-app={app}
      data-count
      data-desk={chrome ? '' : undefined}
      className="theme-light min-h-dvh bg-paper"
    >
      <FormHelpers />
      <div
        className={
          chrome
            ? 'lg:mx-auto lg:grid lg:max-w-[1632px] lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-5 lg:p-4 print:block print:p-0'
            : ''
        }
      >
        {chrome && (
          <SideMenu
            platform={chrome.platform}
            open={chrome.open}
            property={chrome.property}
            photos={chrome.photos}
            className="hidden print:!hidden"
          />
        )}
        <div className={`flex min-w-0 flex-col ${chrome ? 'min-h-dvh lg:min-h-0' : 'min-h-dvh'}`}>
          <header
            className={`sticky top-0 z-10 border-b border-rule/70 bg-paper/90 backdrop-blur ${chrome ? 'lg:static lg:rounded-2xl lg:bg-paper-sunk lg:backdrop-blur-none' : ''}`}
          >
            <div
              className={`mx-auto flex max-w-xl items-center gap-3 px-4 py-3 [body:has([data-wide])_&]:max-w-7xl ${chrome ? 'lg:!max-w-none' : ''}`}
            >
              {manager ? (
                <Link
                  href="/manage"
                  className="lg:hidden rounded-control border border-rule-strong bg-paper-sunk px-2.5 py-1.5 text-sm font-semibold"
                >
                  🏠 მთავარი
                </Link>
              ) : (
                <Link
                  href={home}
                  className="rounded-control border border-rule-strong bg-paper-sunk px-2.5 py-1.5 text-sm font-semibold"
                >
                  🏠 მთავარი
                </Link>
              )}
              {chrome && (
                <>
                  <div
                    id="topbar-slot"
                    className="hidden min-w-0 flex-1 flex-wrap items-center gap-3 lg:flex"
                  />
                  <div className="ml-auto hidden items-center gap-2 lg:flex">
                    <Bell notes={chrome.notes} />
                    <ProfileMenu {...chrome.person} />
                  </div>
                </>
              )}
              <div className={`ml-auto text-right ${chrome ? 'lg:hidden' : ''}`}>
                <p className="text-sm font-medium leading-tight">
                  {profile.full_name ?? profile.email}
                </p>
                <p className="text-xs leading-tight text-ink-faint">{company.name}</p>
              </div>

              <form action="/auth/signout" method="post" className={chrome ? 'lg:hidden' : ''}>
                <button
                  type="submit"
                  className="rounded-control border border-rule-strong px-2.5 py-1.5 text-xs"
                  title="გასვლა"
                >
                  გასვლა
                </button>
              </form>
            </div>
            <OutboxStatus />
            <SwRegister />
          </header>
          <main
            className={`mx-auto w-full min-w-0 max-w-xl flex-1 overflow-x-clip px-4 py-5 has-[[data-wide]]:max-w-7xl ${chrome ? 'lg:max-w-2xl lg:px-1 lg:has-[[data-wide]]:max-w-none' : ''}`}
          >
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
