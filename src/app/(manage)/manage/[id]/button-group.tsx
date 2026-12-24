/** Buttons of one function in one frame, named, so two groups do not run together. */
export default function ButtonGroup({
  title,
  tone = 'green',
  children,
}: {
  title: string;
  tone?: 'green' | 'blue';
  children: React.ReactNode;
}) {
  return (
    <div data-tone={tone} className="module rounded-2xl border border-rule bg-paper-sunk">
      <p className="module-head px-4 py-1.5 text-sm font-semibold text-ink">{title}</p>
      <div className="p-3">{children}</div>
    </div>
  );
}
