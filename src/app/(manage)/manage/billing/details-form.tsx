'use client';

import { useActionState } from 'react';
import { Alert, Button, Field, inputClass } from '@/components/ui';
import { saveDetails, type DetailsState } from './actions';

export default function DetailsForm({
  name,
  taxId,
  address,
  email,
}: {
  name: string | null;
  taxId: string | null;
  address: string | null;
  email: string | null;
}) {
  const [state, action, pending] = useActionState<DetailsState, FormData>(saveDetails, {});
  const v = state.values;
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <Field label="ორგანიზაციის სახელი">
        <input
          name="name"
          required
          defaultValue={v?.name ?? name ?? ''}
          className={inputClass}
        />
      </Field>
      <Field label="საიდენტიფიკაციო კოდი">
        <input
          name="tax_id"
          inputMode="numeric"
          required
          defaultValue={v?.taxId ?? taxId ?? ''}
          className={inputClass}
        />
      </Field>
      <Field label="მისამართი">
        <input
          name="address"
          defaultValue={v?.address ?? address ?? ''}
          className={inputClass}
        />
      </Field>
      <Field label="ინვოისების მეილი">
        <input
          name="email"
          type="email"
          defaultValue={v?.email ?? email ?? ''}
          className={inputClass}
        />
      </Field>
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'ინახება…' : 'შენახვა'}
        </Button>
        {state.notice && <span className="text-sm text-match">{state.notice}</span>}
      </div>
      {state.error && (
        <div className="sm:col-span-2">
          <Alert>{state.error}</Alert>
        </div>
      )}
    </form>
  );
}
