import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import type { Stocktake } from '@/types/database';
import NewStocktakeForm from '@/app/(manage)/manage/new-stocktake-form';
import TopbarSlot from '@/components/topbar-slot';
import { FEATURES } from '@/lib/features';

/** Which home-screen app opened this screen (/count green, /stock orange). */
export type CounterApp = 'assets' | 'stock';
type Mod = 'assets' | 'stock' | 'expiry';
const MODS: { key: Mod; label: string }[] = [
  { key: 'assets', label: '🏷 ძირითადი საშუალებები' },
  { key: 'stock', label: '📦 მარაგები' },
  { key: 'expiry', label: '⏳ ვადიანი' },
];

/**
 * One counter home for all three modules: buttons on top choose what we count
 * (only the person's own modules). The choice is ?m=…; without it the app's
 * own module if allowed, otherwise the first allowed one.
 */
export default async function CounterHome({ app, m }: { app: CounterApp; m?: string }) {
  const { profile, userId, company } = await requireSession();
  const manager = profile.role === 'owner' || profile.role === 'admin';
  // Managers may count too: the app opens here for them as well (Giorgi, 18.12);
  // "🏠 მთავარი" takes them to the manager module.
  const allowedModules = new Set<string>(profile.modules ?? ['stock', 'expiry', 'assets']);
  const mods = MODS.filter((x) => allowedModules.has(x.key));
  const current: Mod | undefined =
    mods.find((x) => x.key === m)?.key ?? mods.find((x) => x.key === app)?.key ?? mods[0]?.key;
  // Landed on the other app's page (e.g. /count without fixed assets): go to
  // the right module so the colour and home button follow it.
  if (!m && current && current !== app)
    redirect(`${app === 'stock' ? '/stock' : '/count'}?m=${current}`);
  const supabase = await createClient();
  const { data } = await supabase
    .from('stocktakes')
    .select('*')
    .is('archived_at', null)
    .order('created_at', { ascending: false })
    .limit(30)
    .returns<Stocktake[]>();
  // A counter sees the stocktakes they are assigned to, plus those with nobody assigned.
  const { data: members } = await supabase
    .from('stocktake_members')
    .select('stocktake_id, user_id')
    .returns<{ stocktake_id: string; user_id: string }[]>();
  const assigned = new Map<string, Set<string>>();
  for (const m of members ?? [])
    assigned.set(m.stocktake_id, (assigned.get(m.stocktake_id) ?? new Set()).add(m.user_id));
  const { data: sites } = profile.can_open
    ? await supabase.from('sites').select('id, name, address, lat, lng').order('name').returns<
        {
          id: string;
          name: string;
          address: string | null;
          lat: number | null;
          lng: number | null;
        }[]
      >()
    : { data: [] };
  const kinds: string[] = current ? [current] : [];
  // A counter limited to some warehouses sees only those (migration 0082).
  const mySites = profile.sites ?? [];
  const { data: allowedSites } = mySites.length
    ? await supabase.from('sites').select('name').in('id', mySites).returns<{ name: string }[]>()
    : { data: null };
  const allowedBranches = allowedSites ? new Set(allowedSites.map((x) => x.name)) : null;
  const mine = (data ?? []).filter(
    (s) =>
      s.status === 'open' &&
      kinds.includes(s.kind) &&
      (manager ||
        ((!allowedBranches || allowedBranches.has(s.branch ?? '')) &&
          (!assigned.has(s.id) || assigned.get(s.id)!.has(userId)))),
  );
  // A "missed" / "re-check" form is not a stocktake of its own here: it is
  // pinned inside its warehouse's stocktake (Giorgi, 23.12). It is listed only
  // when that one is closed or not this person's.
  const parents = new Set(mine.filter((s) => !s.form_kind && s.cycle_id).map((s) => s.cycle_id));
  const open = mine.filter((s) => !s.form_kind || !parents.has(s.cycle_id));

  return (
    // While the new-stocktake form is open, the list of earlier ones is hidden.
    <div className="grid gap-5 [&:has(details[open])>.old]:hidden">
      {manager && (
        <TopbarSlot>
          <h1 className="text-2xl font-semibold">დათვლა</h1>
        </TopbarSlot>
      )}
      {mods.length > 1 && (
        <nav
          className="old grid gap-2"
          style={{ gridTemplateColumns: `repeat(${mods.length}, minmax(0, 1fr))` }}
        >
          {mods.map((x) => (
            <Link
              key={x.key}
              href={`${x.key === 'assets' ? '/count' : '/stock'}?m=${x.key}`}
              aria-current={x.key === current ? 'page' : undefined}
              className={`rounded-control border px-2 py-3 text-center text-sm font-semibold leading-tight ${
                x.key === current
                  ? 'border-match bg-match text-white'
                  : 'border-rule-strong bg-paper-sunk'
              }`}
            >
              {x.label}
            </Link>
          ))}
        </nav>
      )}
      {mods.length === 0 && (
        <p className="text-center text-sm text-ink-soft">
          მოდული არ გაქვს მინიჭებული — მიმართე მენეჯერს.
        </p>
      )}
      {profile.can_open && kinds.length > 0 && (
        <details className="group rounded-control border-2 border-match open:border-rule/70">
          <summary className="cursor-pointer list-none rounded-control bg-match px-4 py-5 text-center text-xl font-semibold text-white group-open:rounded-b-none [&::-webkit-details-marker]:hidden">
            ＋ ახალი ინვენტარიზაცია
          </summary>
          <div className="border-t border-rule/70 p-3">
            <NewStocktakeForm
              kind={kinds[0]}
              kinds={kinds}
              companyName={company.name}
              sites={sites ?? []}
              allowNewSite={false}
              fixed
            />
          </div>
        </details>
      )}

      {/* Without the right, the button stays visible but faded: the counter
          knows it exists and whom to ask. */}
      {!profile.can_open && kinds.length > 0 && (
        <div aria-disabled className="grid gap-1 opacity-50">
          <span className="cursor-not-allowed select-none rounded-control bg-ink-faint px-4 py-5 text-center text-xl font-semibold text-white">
            ＋ ახალი ინვენტარიზაცია
          </span>
          <span className="text-center text-xs text-ink-soft">
            გახსნის უფლება არ გაქვს — მენეჯერს შეუძლია მოგცეს.
          </span>
        </div>
      )}

      {open.length === 0 ? (
        <p className="old text-center text-sm text-ink-soft">
          ღია ინვენტარიზაცია არ არის.{profile.can_open ? '' : ' მიმართე მენეჯერს.'}
        </p>
      ) : (
        <ul className="old grid gap-1.5">
          {open.map((s) => (
            <li key={s.id}>
              <Link
                href={`/count/${s.id}`}
                className="flex items-center justify-between gap-3 rounded-control border border-rule/70 bg-paper-sunk px-3 py-2.5"
              >
                <span className="min-w-0 truncate font-semibold">
                  {s.branch ?? s.client_name ?? s.name}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-ink-faint">
                  {s.number.replace(/^INV-\d{4}-/, '№')} ·{' '}
                  {new Date(s.count_date).toLocaleDateString('ka-GE')}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {/* 📥 Putaway (19.12): goods that arrived, onto a shelf — a module of its own. */}
      {(allowedModules.has('stock') || allowedModules.has('expiry')) && (
        <Link
          href="/putaway"
          className="old flex items-center justify-center gap-2 rounded-control border border-rule/70 bg-paper-sunk px-4 py-3 font-semibold"
        >
          📥 თაროზე დადება
        </Link>
      )}

      {FEATURES.counterLabels && (
        <Link
          href="/count/print"
          className="old flex items-center justify-center gap-2 rounded-control border border-rule/70 bg-paper-sunk px-4 py-3 font-semibold"
        >
          🏷 თაროების ეტიკეტები
        </Link>
      )}
    </div>
  );
}
