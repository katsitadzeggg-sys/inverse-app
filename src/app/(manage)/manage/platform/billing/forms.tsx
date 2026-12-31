'use client';

import { useActionState } from 'react';
import { Button, inputClass } from '@/components/ui';
import { issueMonth, mailNow, setBilling, setJob, type ActState } from './actions';

export function PlanForm({
  company,
  active,
  base,
  perUser,
  included,
  limit,
}: {
  /** Photo recognitions a month; null: no limit; undefined: before 0118. */
  limit?: number | null;
  company: string;
  active: boolean;
  base: number;
  perUser: number;
  included: number;
}) {
  const [state, action, pending] = useActionState<ActState, FormData>(setBilling, {});
  const small = `${inputClass} !w-20 px-2 py-1`;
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
      {limit !== undefined && (
        <label className="flex items-center gap-1 whitespace-nowrap">
          📷 თვეში
          <input
            name="ai_limit"
            inputMode="numeric"
            defaultValue={limit ?? ''}
            placeholder="∞"
            className={small}
            aria-label="ფოტოთი ამოცნობის თვიური ლიმიტი"
          />
        </label>
      )}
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
        className={`${inputClass} !w-44`}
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

/** Automatic issue and mail: two switches, off until the owner turns them on. */
export function JobForm({ issue, mail }: { issue: boolean; mail: boolean }) {
  const [state, action, pending] = useActionState<ActState, FormData>(setJob, {});
  return (
    <form action={action} className="grid gap-2 text-sm">
      <label className="flex items-center gap-2">
        <input type="checkbox" name="issue" defaultChecked={issue} className="h-4 w-4" />
        ინვოისი ყოველი თვის 1-ში თავისით გამოიწეროს
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="mail" defaultChecked={mail} className="h-4 w-4" />
        და კლიენტს მეილზე გაეგზავნოს (PDF-ით)
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="secondary" disabled={pending}>
          შენახვა
        </Button>
        {state.error && <span className="text-mismatch">{state.error}</span>}
        {state.notice && <span className="text-match">{state.notice}</span>}
      </div>
    </form>
  );
}

export function MailButton({ invoice, again }: { invoice: string; again: boolean }) {
  const [state, action, pending] = useActionState<ActState, FormData>(mailNow, {});
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="invoice" value={invoice} />
      <button type="submit" disabled={pending} className="underline disabled:opacity-60">
        {pending ? 'იგზავნება…' : again ? '✉ თავიდან' : '✉ მეილზე გაგზავნა'}
      </button>
      {state.error && <span className="text-mismatch">{state.error}</span>}
    </form>
  );
}
