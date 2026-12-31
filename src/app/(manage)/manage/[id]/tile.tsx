/** A key of the count's page: the sign above, the word below (Giorgi, 30.12). */
export const tile =
  'inline-flex h-[4.5rem] min-w-[5.25rem] max-lg:h-[5.25rem] max-lg:w-full flex-col items-center justify-center gap-1 rounded-xl border-[1.5px] border-rule-strong bg-paper-sunk px-2.5 text-center text-xs font-semibold leading-tight text-ink shadow-sm transition hover:border-[#1f7a4d] hover:bg-[#1f7a4d]/5 hover:text-[#155c39] active:translate-y-px disabled:opacity-60';

export function TileFace({
  sign,
  children,
  note,
}: {
  sign: React.ReactNode;
  children: React.ReactNode;
  note?: React.ReactNode;
}) {
  return (
    <>
      <span className="text-xl leading-none">{sign}</span>
      <span>{children}</span>
      {note && <span className="font-medium tabular-nums text-ink-soft">{note}</span>}
    </>
  );
}
