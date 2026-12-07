import type { SupabaseClient } from '@supabase/supabase-js';
import type { Stocktake } from '@/types/database';
import SignPad from './sign-pad';

type Sig = {
  role: 'counter' | 'client';
  full_name: string;
  image: string;
  signed_at: string;
  voided_at: string | null;
};

const ROLES = [
  { role: 'counter', label: 'აღწერის თანამშრომელი' },
  { role: 'client', label: 'კლიენტის წარმომადგენელი' },
] as const;

/**
 * Signatures at the foot of the act. A closed act can be signed on screen;
 * an open one shows the blank lines. Reopening voids earlier signatures —
 * shown as a note, so the act is signed again after the next close.
 */
export default async function ActSignatures({
  supabase,
  st,
}: {
  supabase: SupabaseClient;
  st: Stocktake;
}) {
  const { data } = await supabase
    .from('act_signatures')
    .select('role, full_name, image, signed_at, voided_at')
    .eq('stocktake_id', st.id)
    .order('signed_at');
  const sigs = (data ?? []) as Sig[];
  const live = new Map(sigs.filter((s) => !s.voided_at).map((s) => [s.role, s]));
  const voided = sigs.some((s) => s.voided_at);
  const closed = st.status === 'closed';
  const when = (t: string) =>
    new Date(t).toLocaleString('ka-GE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Tbilisi',
    });

  return (
    <div className="grid gap-3 px-4 py-6">
      {voided && live.size === 0 && (
        <p className="rounded-[4px] border border-[#f6ad55] bg-[#fffaf0] px-3 py-1.5 text-[#9c4221] print:hidden">
          ინვენტარიზაცია ხელახლა გაიხსნა — ძველი ხელმოწერები გაუქმდა.
          {closed ? ' მოაწერეთ ხელახლა.' : ' დახურვის შემდეგ მოაწერეთ ხელახლა.'}
        </p>
      )}
      <div className="grid gap-6 sm:grid-cols-2">
        {ROLES.map(({ role, label }) => {
          const s = live.get(role);
          return (
            <div key={role} className="grid content-start gap-2">
              <p className="font-semibold">{label}:</p>
              {s ? (
                <div className="grid gap-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={s.image}
                    alt={`ხელმოწერა — ${s.full_name}`}
                    className="h-20 w-auto self-start"
                  />
                  <p>
                    {s.full_name} <span className="text-[#718096]">· {when(s.signed_at)}</span>
                  </p>
                </div>
              ) : (
                <>
                  <p>______________________ / ______________________</p>
                  {closed && <SignPad stocktakeId={st.id} role={role} label={label} />}
                </>
              )}
            </div>
          );
        })}
      </div>
      {!closed && (
        <p className="text-sm text-[#718096] print:hidden">
          ხელის მოწერა ეკრანზე შესაძლებელია ინვენტარიზაციის დახურვის შემდეგ.
        </p>
      )}
    </div>
  );
}
