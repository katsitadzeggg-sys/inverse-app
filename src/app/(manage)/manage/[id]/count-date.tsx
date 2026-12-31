'use client';

import { setCountDate } from '@/app/(count)/count/actions';

/** The count date in the header: click, pick a day, saved at once. */
export default function CountDate({ id, date }: { id: string; date: string }) {
  return (
    <form action={setCountDate.bind(null, id)} className="inline">
      <label
        title="თვლის თარიღი — აქტში ეს ჩაიწერება. დააჭირე შესაცვლელად"
        className="cursor-pointer"
      >
        <span className="max-sm:hidden">· </span>
        <input
          type="date"
          name="count_date"
          defaultValue={date}
          onChange={(e) => e.currentTarget.form?.requestSubmit()}
          className="cursor-pointer rounded border border-transparent bg-transparent px-1 text-sm text-ink-faint hover:border-rule-strong"
        />
      </label>
    </form>
  );
}
