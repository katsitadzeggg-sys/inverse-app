import type { Stage } from '@/lib/count-stage';

const BAR = ['bg-[#2563eb]', 'bg-[#7c3aed]', 'bg-review', 'bg-match'];

/** Four steps, filled up to the present one, and what it is in words. */
export default function StageLine({ stage, pct }: { stage: Stage; pct?: number | null }) {
  return (
    <span className="grid w-full gap-1.5">
      <span aria-hidden className="grid grid-cols-4 gap-1">
        {BAR.map((_, i) => (
          <span
            key={i}
            className={`h-1.5 rounded-full ${i < stage.step ? BAR[stage.step - 1] : 'bg-rule/60'}`}
          />
        ))}
      </span>
      {/* The per cent on a line of its own: in a narrow column the words broke anywhere. */}
      <span className="grid text-sm font-medium leading-snug tabular-nums text-ink-soft">
        {pct != null && stage.step > 1 && <b className="text-ink">{pct}% დათვლილია</b>}
        <span>
          {stage.step === 4 && '✓ '}
          {stage.label}
        </span>
      </span>
    </span>
  );
}
