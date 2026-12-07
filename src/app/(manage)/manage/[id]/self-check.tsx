import { headers } from 'next/headers';
import type { SupabaseClient } from '@supabase/supabase-js';
import { appUrlFrom } from '@/lib/app-url';
import SelfCheckRow from './self-check-row';

/**
 * „ჩემთანაა“ for the manager: one link per responsible person in the
 * register, their answers, and the assets they say are not with them.
 * Answers are shown beside the count; they do not change it.
 */
export default async function SelfCheck({
  supabase,
  stocktakeId,
}: {
  supabase: SupabaseClient;
  stocktakeId: string;
}) {
  const [{ data: reg }, { data: links }, { data: answers }] = await Promise.all([
    supabase
      .from('asset_register')
      .select('id, inv_no, name, room, responsible')
      .eq('stocktake_id', stocktakeId)
      .not('responsible', 'is', null),
    supabase
      .from('asset_self_links')
      .select('id, responsible, token')
      .eq('stocktake_id', stocktakeId)
      .is('revoked_at', null),
    supabase
      .from('asset_self_checks')
      .select('link_id, register_id, answer, note, photo, answered_at')
      .eq('stocktake_id', stocktakeId),
  ]);
  const register = (reg ?? []) as {
    id: string;
    inv_no: string;
    name: string;
    room: string | null;
    responsible: string;
  }[];
  if (register.length === 0) return null;
  const key = (s: string) => s.trim().toLowerCase();
  const people = new Map<string, { name: string; total: number }>();
  for (const r of register) {
    if (!r.responsible.trim()) continue;
    const p = people.get(key(r.responsible)) ?? { name: r.responsible.trim(), total: 0 };
    p.total++;
    people.set(key(r.responsible), p);
  }
  const ans = (answers ?? []) as {
    link_id: string;
    register_id: string;
    answer: 'here' | 'not_here';
    note: string | null;
    photo: string | null;
    answered_at: string;
  }[];
  const appUrl = appUrlFrom(await headers());
  const linkBy = new Map(
    ((links ?? []) as { id: string; responsible: string; token: string }[]).map((l) => [
      key(l.responsible),
      {
        id: l.id,
        url: `${appUrl}/me/${l.token}`,
        here: ans.filter((a) => a.link_id === l.id && a.answer === 'here').length,
        notHere: ans.filter((a) => a.link_id === l.id && a.answer === 'not_here').length,
      },
    ]),
  );
  const byId = new Map(register.map((r) => [r.id, r]));
  const missing = ans.filter((a) => a.answer === 'not_here');
  const photos = ans.filter((a) => a.photo);

  return (
    <details className="rounded-xl border border-rule bg-white px-4 py-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        ✋ ჩემთანაა — პასუხისმგებელი პირები თავად ადასტურებენ ({people.size})
      </summary>
      <p className="mt-2 text-ink-soft">
        გაუგზავნეთ ბმული: ადამიანი შესვლის გარეშე ხედავს მხოლოდ თავის ნივთებს და მონიშნავს, მასთანაა
        თუ არა. პასუხი დათვლას არ ცვლის — აქ ჩანს დათვლის გვერდით.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full">
          <thead className="text-left text-xs text-ink-faint">
            <tr className="border-b border-rule/70">
              <th className="py-1 pr-2">პასუხისმგებელი</th>
              <th className="px-2">ნივთი</th>
              <th className="px-2">პასუხი</th>
              <th className="pl-2" />
            </tr>
          </thead>
          <tbody>
            {[...people.entries()]
              .sort((a, b) => a[1].name.localeCompare(b[1].name, 'ka'))
              .map(([k, p]) => (
                <SelfCheckRow
                  key={k}
                  stocktakeId={stocktakeId}
                  responsible={p.name}
                  total={p.total}
                  link={linkBy.get(k) ?? null}
                />
              ))}
          </tbody>
        </table>
      </div>
      {missing.length > 0 && (
        <div className="mt-3 rounded-lg border border-[#f5c2c2] bg-[#fdf2f2] p-3">
          <p className="font-semibold text-mismatch">✗ „ჩემთან არ არის“ ({missing.length})</p>
          <ul className="mt-1 grid gap-0.5">
            {missing.map((a) => {
              const r = byId.get(a.register_id);
              return (
                <li key={`${a.link_id}-${a.register_id}`}>
                  {r?.inv_no} {r?.name}
                  {r?.room && ` (${r.room})`} — {r?.responsible}
                  {a.note && <span className="text-ink-soft"> · „{a.note}“</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {photos.length > 0 && (
        <div className="mt-3">
          <p className="font-semibold">📷 გამოგზავნილი ფოტოები ({photos.length})</p>
          <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {photos.map((a) => {
              const r = byId.get(a.register_id);
              return (
                <li key={`p-${a.link_id}-${a.register_id}`} className="grid gap-1">
                  <a href={a.photo!} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={a.photo!}
                      alt={r?.name ?? ''}
                      loading="lazy"
                      className="aspect-square w-full rounded-md object-cover"
                    />
                  </a>
                  <span className="text-xs">
                    <b>{r?.inv_no}</b> {r?.name}
                    <span className="block text-ink-faint">
                      {r?.responsible} · {new Date(a.answered_at).toLocaleDateString('ka-GE')}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </details>
  );
}
