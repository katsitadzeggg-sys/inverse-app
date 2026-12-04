'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import DataGrid from '@/components/data-grid';
import { cancelInvite, removeMember, restoreMember, setModules, setRole } from './actions';

export type TeamRow = {
  id: string;
  /** member: active; invite: not registered yet; removed: deactivated. */
  state: 'member' | 'invite' | 'removed';
  name: string;
  email: string;
  role: string;
  modules: string[];
  canOpen: boolean;
  canSeeBook: boolean;
  /** Warehouses (site ids) this counter may count in; empty = all. */
  sites?: string[];
  me: boolean;
  /** The viewer may change this person (not themselves, not the owner). */
  editable: boolean;
};

const ROLE: Record<string, string> = {
  owner: 'მფლობელი',
  admin: 'მენეჯერი',
  member: 'აღწერის თანამშრომელი',
  viewer: 'მნახველი',
};
const MOD: [string, string][] = [
  ['stock', '📦 მარაგები'],
  ['expiry', '⏳ ვადიანი'],
  ['assets', '🏷 ძირ. საშ.'],
];
const MOD_TEXT: Record<string, string> = {
  stock: 'მარაგები',
  expiry: 'ვადიანი',
  assets: 'ძირითადი საშუალებები',
};
const STATE: Record<TeamRow['state'], [string, string]> = {
  member: ['აქტიური', 'bg-[#e3f4ea] text-[#155c39]'],
  invite: ['მოლოდინში', 'bg-[#fdf3dc] text-[#8a5a00]'],
  removed: ['დეაქტივირებული', 'bg-[#eceff1] text-[#5f6b66]'],
};

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    run: (f: () => Promise<void>) =>
      start(async () => {
        await f();
        router.refresh();
      }),
  };
}

/** Role, changed in place (saved on choosing). */
function RoleCell({ data, context }: ICellRendererParams<TeamRow, unknown, Ctx>) {
  const { pending, run } = useAct();
  if (!data) return null;
  if (!data.editable || data.state !== 'member') return <span>{ROLE[data.role] ?? data.role}</span>;
  const roles = context?.owner ? ['admin', 'member', 'viewer'] : ['member', 'viewer'];
  return (
    <select
      defaultValue={data.role}
      disabled={pending}
      onChange={(e) => {
        const fd = new FormData();
        fd.set('role', e.target.value);
        run(() => setRole(data.id, fd));
      }}
      className="w-full rounded-md border border-rule-strong px-2 py-1 text-xs"
    >
      {roles.map((r) => (
        <option key={r} value={r}>
          {ROLE[r]}
        </option>
      ))}
    </select>
  );
}

type Site = { id: string; name: string };
type Ctx = { owner: boolean; sites: Site[] };

/**
 * A counter's rights in one window: modules and warehouses as dropdown
 * lists of ticked boxes, plus "open" and "see the book". Saved with one button.
 */
function RightsCell({ data, context }: ICellRendererParams<TeamRow, unknown, Ctx>) {
  const { pending, run } = useAct();
  const [show, setShow] = useState(false);
  const [mods, setMods] = useState<string[]>(data?.modules ?? []);
  const [sites, setSites] = useState<string[]>(data?.sites ?? []);
  const [open, setOpen] = useState(!!data?.canOpen);
  const [book, setBook] = useState(!!data?.canSeeBook);
  if (!data || data.state !== 'member' || data.role !== 'member')
    return <span className="text-ink-faint">—</span>;
  const all = context?.sites ?? [];
  const siteNames = all.filter((x) => (data.sites ?? []).includes(x.id)).map((x) => x.name);
  const summary = [
    MOD.filter(([k]) => data.modules.includes(k))
      .map(([, v]) => v.split(' ')[0])
      .join(''),
    siteNames.length ? siteNames.join(', ') : 'ყველა საწყობი',
  ].join(' · ');
  const toggle = (list: string[], k: string, on: boolean) =>
    on ? [...list, k] : list.filter((x) => x !== k);
  const row = 'flex items-center gap-2 py-1 text-sm';
  return (
    <>
      <button
        type="button"
        disabled={!data.editable || pending}
        onClick={() => setShow(true)}
        className="w-full truncate rounded-md border border-rule-strong px-2 py-1 text-left text-xs"
        title={summary}
      >
        ⚙ {summary}
      </button>
      {show &&
        // Outside the grid: its rows are moved with transforms, which would trap a fixed window.
        createPortal(
          <div
            className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
            onClick={() => setShow(false)}
          >
            <div
              className="grid max-h-[85vh] w-full max-w-sm gap-3 overflow-auto rounded-2xl bg-paper p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-lg font-semibold">{data.name} — უფლებები</p>
              <details open className="rounded-lg border border-rule/70 px-3 py-2">
                <summary className="cursor-pointer font-semibold">
                  მოდულები ({mods.length || 'არცერთი'})
                </summary>
                {MOD.map(([k, v]) => (
                  <label key={k} className={row}>
                    <input
                      type="checkbox"
                      checked={mods.includes(k)}
                      onChange={(e) => setMods(toggle(mods, k, e.target.checked))}
                    />
                    {v}
                  </label>
                ))}
              </details>
              <details open className="rounded-lg border border-rule/70 px-3 py-2">
                <summary className="cursor-pointer font-semibold">
                  საწყობები ({sites.length || 'ყველა'})
                </summary>
                <p className="py-1 text-xs text-ink-faint">არცერთი მონიშნული — ყველა საწყობი.</p>
                {all.length === 0 && <p className="text-sm">საწყობები ჯერ არ არის.</p>}
                {all.map((x) => (
                  <label key={x.id} className={row}>
                    <input
                      type="checkbox"
                      checked={sites.includes(x.id)}
                      onChange={(e) => setSites(toggle(sites, x.id, e.target.checked))}
                    />
                    {x.name}
                  </label>
                ))}
              </details>
              <label className={row}>
                <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
                ➕ ინვენტარიზაციის გახსნა
              </label>
              <label className={row}>
                <input type="checkbox" checked={book} onChange={(e) => setBook(e.target.checked)} />
                👁 ნაშთის ხედვა
              </label>
              {!mods.length && <p className="text-sm text-review">ერთი მოდული მაინც მონიშნე.</p>}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!mods.length || pending}
                  onClick={() => {
                    const fd = new FormData();
                    for (const x of mods) fd.append('modules', x);
                    for (const x of sites) fd.append('sites', x);
                    if (open) fd.set('can_open', '1');
                    if (book) fd.set('can_see_book', '1');
                    run(() => setModules(data.id, fd));
                    setShow(false);
                  }}
                  className="flex-1 rounded-control bg-accent px-4 py-2 font-semibold text-white"
                >
                  შენახვა
                </button>
                <button
                  type="button"
                  onClick={() => setShow(false)}
                  className="rounded-control border border-rule-strong px-4 py-2"
                >
                  გაუქმება
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function Actions({ data }: ICellRendererParams<TeamRow>) {
  const { pending, run } = useAct();
  if (!data || !data.editable) return null;
  const b = 'rounded-full px-2.5 py-1 text-xs font-medium disabled:opacity-50';
  if (data.state === 'invite')
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() => run(() => cancelInvite(data.id))}
        className={`${b} text-[#8a5a00] hover:bg-[#fdf3dc]`}
      >
        გაუქმება
      </button>
    );
  if (data.state === 'removed')
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() => run(() => restoreMember(data.id))}
        className={`${b} text-[#155c39] hover:bg-[#e3f4ea]`}
      >
        ↺ გააქტიურება
      </button>
    );
  return (
    <button
      type="button"
      disabled={pending}
      title="შესვლას ვეღარ შეძლებს; სახელი ძველ აქტებზე რჩება. დაბრუნება შეიძლება."
      onClick={() => run(() => removeMember(data.id))}
      className={`${b} text-mismatch hover:bg-mismatch/10`}
    >
      დეაქტივაცია
    </button>
  );
}

/** Staff in one table: active people, pending invites and deactivated ones. */
export default function TeamGrid({
  rows,
  owner,
  sites = [],
}: {
  rows: TeamRow[];
  owner: boolean;
  sites?: Site[];
}) {
  const columns = useMemo<ColDef<TeamRow>[]>(
    () => [
      {
        headerName: 'სახელი',
        field: 'name',
        minWidth: 180,
        flex: 1,
        pinned: 'left',
        cellRenderer: (p: ICellRendererParams<TeamRow>) => (
          <span className="font-medium">
            {p.value}
            {p.data?.me && <span className="text-ink-faint"> (შენ)</span>}
          </span>
        ),
      },
      { headerName: 'ელ-ფოსტა', field: 'email', minWidth: 200, flex: 1 },
      {
        headerName: 'როლი',
        field: 'role',
        width: 200,
        cellRenderer: RoleCell,
        valueFormatter: (p) => ROLE[p.value as string] ?? (p.value as string),
        filterValueGetter: (p) => ROLE[p.data?.role ?? ''] ?? '',
      },
      {
        headerName: 'მოდულები და უფლებები',
        colId: 'rights',
        width: 380,
        // For the CSV file: the ticked rights in words.
        valueGetter: (p) => {
          const d = p.data;
          if (!d || d.state !== 'member' || d.role !== 'member') return '';
          return [
            ...MOD.filter(([k]) => d.modules.includes(k)).map(([k]) => MOD_TEXT[k]),
            d.canOpen ? 'გახსნა' : '',
            d.canSeeBook ? 'ნაშთის ხედვა' : '',
            d.sites?.length ? `საწყობები: ${d.sites.length}` : '',
          ]
            .filter(Boolean)
            .join(', ');
        },
        sortable: false,
        filter: false,
        cellRenderer: RightsCell,
      },
      {
        headerName: 'სტატუსი',
        field: 'state',
        width: 170,
        valueFormatter: (p) => STATE[(p.value as TeamRow['state']) ?? 'member'][0],
        filterValueGetter: (p) => STATE[p.data?.state ?? 'member'][0],
        cellRenderer: (p: ICellRendererParams<TeamRow>) => {
          const [t, c] = STATE[(p.value as TeamRow['state']) ?? 'member'];
          return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${c}`}>{t}</span>;
        },
      },
      {
        headerName: 'მოქმედება',
        colId: 'actions',
        width: 150,
        sortable: false,
        filter: false,
        pinned: 'right',
        cellRenderer: Actions,
      },
    ],
    [],
  );
  return (
    <DataGrid
      rows={rows}
      columns={columns}
      rowId={(r) => `${r.state}-${r.id}`}
      fileName="gundi"
      height={Math.min(640, 150 + rows.length * 40)}
      context={{ owner, sites }}
    />
  );
}
