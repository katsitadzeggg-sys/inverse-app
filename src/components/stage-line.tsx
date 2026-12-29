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
      <span className="text-sm font-medium tabular-nums text-ink-soft">
        {/* From the second step on the per cent is no longer in the words. */}
        {pct != null && stage.step > 1 && <b className="text-ink">{pct}% დათვლილია · </b>}
        {stage.step === 4 ? '✓' : `${stage.step}.`} {stage.label}
      </span>
    </span>
  );
}
