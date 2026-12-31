'use client';

import { useFormStatus } from 'react-dom';
import { payInvoice } from './actions';

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex items-center gap-2 rounded-control bg-[#1f7a4d] px-4 py-2 text-sm font-semibold whitespace-nowrap text-white disabled:opacity-60"
    >
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        aria-hidden
      >
        <path d="M3 6h18v12H3zM3 10h18M7 15h4" />
      </svg>
      {pending ? 'იხსნება ბანკის გვერდი…' : label}
    </button>
  );
}

/** Opens the bank's payment page; the card is typed there, not in the app. */
export default function PayButton({
  invoice,
  label = 'ბარათით გადახდა',
}: {
  invoice: string;
  label?: string;
}) {
  return (
    <form action={payInvoice} className="no-print">
      <input type="hidden" name="invoice" value={invoice} />
      <Submit label={label} />
    </form>
  );
}
