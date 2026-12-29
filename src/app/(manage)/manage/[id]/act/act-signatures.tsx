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

/** Who signs: the warehouse on the left, the count on the right (Giorgi, 30.12). */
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
  const when = (t: string) =>
    new Date(t).toLocaleDateString('ka-GE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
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
      <div className="grid break-inside-avoid gap-10 sm:grid-cols-2 print:grid-cols-2">
        {ROLES.map(({ role, stock, assets }) => {
          const label = st.kind === 'assets' ? assets : stock;
          const s = live.get(role);
          return (
            <div key={role} className="grid content-start gap-4">
              <p className="font-semibold">{label}</p>
              <Field label="სახელი, გვარი">{s?.full_name}</Field>
              <div className="flex items-end gap-4">
                <Field label="ხელმოწერა">
                  {s && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.image} alt={`ხელმოწერა — ${s.full_name}`} className="h-16 w-auto" />
                  )}
                </Field>
                <div className="flex w-40 shrink-0">
                  <Field label="თარიღი">{s && when(s.signed_at)}</Field>
                </div>
              </div>
              {closed && !s && <SignPad stocktakeId={st.id} role={role} label={label} />}
            </div>
          );
        })}
      </div>
      {/* The commission signs too, on paper (Giorgi, 30.12); assets have their own list above. */}
      {st.kind !== 'assets' && (
        <div className="grid break-inside-avoid gap-4 pt-4">
          <p className="font-semibold">კომისიის წევრები</p>
          {[1, 2, 3].map((k) => (
            <div key={k} className="flex items-end gap-4">
              <span className="w-4">{k}.</span>
              <Field label="სახელი, გვარი" />
              <Field label="ხელმოწერა" />
              <div className="flex w-40 shrink-0">
                <Field label="თარიღი" />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
