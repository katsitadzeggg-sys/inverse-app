import { createClient } from '@/lib/supabase/server';
import SelfItem from './self-item';

export const metadata = { title: 'ჩემთანაა — Inverse', robots: { index: false } };

type Row = {
  company: string;
  stocktake: string;
  responsible: string;
  register_id: string;
  inv_no: string;
  name: string;
  room: string | null;
  serial: string | null;
  model: string | null;
  answer: 'here' | 'not_here' | null;
  note: string | null;
  has_photo: boolean;
};

/**
 * „ჩემთანაა“: the responsible person confirms, without signing in, which of
 * the assets on their name are with them. Answers do not change the count.
 */
export default async function SelfCheckPage({ params }: PageProps<'/me/[token]'>) {
  const { token } = await params;
  const supabase = await createClient();
  const { data } = /^[0-9a-f]{64}$/.test(token)
    ? await supabase.rpc('self_check_items', { p_token: token })
    : { data: null };
  const rows = (data ?? []) as Row[];

  if (rows.length === 0)
    return (
      <main className="mx-auto grid min-h-dvh max-w-lg content-center gap-3 p-6 text-center">
        <h1 className="text-xl font-semibold">ბმული არ მუშაობს</h1>
        <p className="text-ink-soft">
          ბმული გაუქმებულია, ინვენტარიზაცია დასრულებულია ან თქვენზე ნივთი არ არის რიცხული. მიმართეთ
          ინვენტარიზაციის მენეჯერს.
        </p>
      </main>
    );

  const first = rows[0];
  const answered = rows.filter((r) => r.answer).length;

  return (
    <main className="mx-auto grid max-w-lg gap-4 p-4 pb-16">
      <header className="grid gap-1">
        <p className="text-sm text-ink-faint">
          {first.company} · {first.stocktake}
        </p>
        <h1 className="text-xl font-semibold">✋ ჩემთანაა — {first.responsible}</h1>
        <p className="text-sm text-ink-soft">
          ქვემოთ არის ნივთები, რომლებიც თქვენზეა რიცხული. თითოეულზე მონიშნეთ, თქვენთანაა თუ არა.
          შეგიძლიათ ფოტოც დაურთოთ.
        </p>
        <p className="text-sm font-medium">
          პასუხი გაცემულია: {answered}/{rows.length}
        </p>
      </header>
      <ul className="grid gap-3">
        {rows.map((r) => (
          <SelfItem
            key={r.register_id}
            token={token}
            item={{
              id: r.register_id,
              invNo: r.inv_no,
              name: r.name,
              room: r.room,
              detail: [r.model, r.serial && `S/N ${r.serial}`].filter(Boolean).join(' · '),
              answer: r.answer,
              note: r.note,
              hasPhoto: r.has_photo,
            }}
          />
        ))}
      </ul>
    </main>
  );
}
