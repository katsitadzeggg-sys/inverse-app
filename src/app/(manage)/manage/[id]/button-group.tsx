/** Buttons of one function in one frame, named, so two groups do not run together. */
export default function ButtonGroup({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-rule-strong/70 bg-paper px-3 pb-3 pt-2">
      <p className="mb-1.5 px-1 text-xs font-semibold text-ink-faint">{title}</p>
      {children}
    </div>
  );
}
