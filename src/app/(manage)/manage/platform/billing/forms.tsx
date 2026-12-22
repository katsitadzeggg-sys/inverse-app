'use client';

import { useActionState } from 'react';
import { Button, inputClass } from '@/components/ui';
import { issueMonth, setBilling, type ActState } from './actions';

export function PlanForm({
  company,
  active,
  base,
  perUser,
  included,
}: {
  company: string;
  active: boolean;
  base: number;
  perUser: number;
  included: number;
}) {
  const [state, action, pending] = useActionState<ActState, FormData>(setBilling, {});
  const small = `${inputClass} w-20 px-2 py-1`;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-sm">
      <input type="hidden" name="company" value={company} />
      <label className="flex items-center gap-1">
        <input type="checkbox" name="active" defaultChecked={active} /> ჩართული
      </label>
      <input name="base" defaultValue={base} className={small} aria-label="ფასი" />
      <span>+</span>
      <input name="per_user" defaultValue={perUser} className={small} aria-label="მთვლელზე" />
      <span>× ზედმეტზე, ფასში</span>
      <input name="included" defaultValue={included} className={small} aria-label="შედის" />
      <Button type="submit" variant="secondary" disabled={pending}>
        შენახვა
      </Button>
      {state.error && <span className="text-mismatch">{state.error}</span>}
      {state.notice && <span className="text-match">{state.notice}</span>}
    </form>
  );
}

export function IssueForm({ period }: { period: string }) {
  const [state, action, pending] = useActionState<ActState, FormData>(issueMonth, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-sm">
      <input
        type="month"
        name="month"
        defaultValue={period.slice(0, 7)}
        className={`${inputClass} w-40`}
        onChange={(e) => {
          const p = e.currentTarget.form?.elements.namedItem('period') as HTMLInputElement | null;
          if (p) p.value = `${e.currentTarget.value}-01`;
        }}
      />
      <input type="hidden" name="period" defaultValue={period} />
      <Button type="submit" disabled={pending}>
        {pending ? 'გამოიწერება…' : 'ინვოისების გამოწერა ამ თვისთვის'}
      </Button>
      {state.error && <span className="text-mismatch">{state.error}</span>}
      {state.notice && <span className="text-match">{state.notice}</span>}
    </form>
  );
}
