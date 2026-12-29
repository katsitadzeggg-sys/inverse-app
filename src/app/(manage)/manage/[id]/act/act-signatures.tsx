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

/** The day the document is drawn up: the day it was closed, until then today. */
export const actDate = (closedAt: string | null) =>
  (closedAt ? new Date(closedAt) : new Date()).toLocaleDateString('ka-GE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Tbilisi',
  });

/** Who signs: the warehouse and the count, then the commission (Giorgi, 30.12). */
const ROLES = [
  { role: 'client', stock: 'საწყობზე პასუხისმგებელი', assets: 'კლიენტის წარმომადგენელი' },
  { role: 'counter', stock: 'ინვენტარიზაციის სპეციალისტი', assets: 'აღწერის თანამშრომელი' },
] as const;

/** "Name ______": the words, then a line to write on (or what was signed). */
function Field({ label, children }: { label: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 items-end gap-2">
      <span className="whitespace-nowrap">{label}:</span>
      <span className="flex min-h-6 min-w-0 flex-1 items-end border-b border-[#1a202c]">
        {children}
      </span>
    </div>
  );
}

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
  const roles = ROLES.map((r) => ({ ...r, label: st.kind === 'assets' ? r.assets : r.stock }));
  // The commission signs on paper; assets have their own list above.
  const rows: { label: string; sig?: Sig }[] = [
    ...roles.map((r) => ({ label: r.label, sig: live.get(r.role) })),
    ...(st.kind === 'assets' ? [] : Array.from({ length: 3 }, () => ({ label: 'კომისიის წევრი' }))),
  ];

  return (
    <div className="grid gap-3 px-4 py-6">
      {voided && live.size === 0 && (
        <p className="rounded-[4px] border border-[#f6ad55] bg-[#fffaf0] px-3 py-1.5 text-[#9c4221] print:hidden">
          ინვენტარიზაცია ხელახლა გაიხსნა — ძველი ხელმოწერები გაუქმდა.
          {closed ? ' მოაწერეთ ხელახლა.' : ' დახურვის შემდეგ მოაწერეთ ხელახლა.'}
        </p>
      )}
      {/* One look for everyone and one date, filled in by itself (Giorgi, 30.12). */}
      <div className="grid break-inside-avoid gap-5">
        {rows.map(({ label, sig }, i) => (
          <div key={i} className="flex items-end gap-4">
            <span className="w-4 shrink-0">{i + 1}.</span>
            <span className="w-60 shrink-0 whitespace-nowrap font-semibold">{label}</span>
            <Field label="სახელი, გვარი">{sig?.full_name}</Field>
            <Field label="ხელმოწერა">
              {sig && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={sig.image} alt={`ხელმოწერა — ${sig.full_name}`} className="h-16 w-auto" />
              )}
            </Field>
          </div>
        ))}
        <p className="text-right">
          თარიღი: <b>{actDate(st.closed_at)}</b>
        </p>
      </div>
      {closed && live.size < roles.length && (
        <div className="grid gap-3 sm:grid-cols-2 print:hidden">
          {roles
            .filter((r) => !live.has(r.role))
            .map((r) => (
              <SignPad key={r.role} stocktakeId={st.id} role={r.role} label={r.label} />
            ))}
        </div>
      )}
    </div>
  );
}
