// Styled <progress> element follows Modern Web Guidance progress and motion patterns
import { Check } from "lucide-react";
import {
  formatInrAmount,
  toPaise,
  type TierProgressEvaluation,
} from "@/lib/coupon-engine";

interface TierProgressBarProps {
  evaluation: TierProgressEvaluation;
  /** Optional projected status when user hasn't added the current product to cart yet */
  projectedHint?: string | null;
  compact?: boolean;
}

function computeVisualPercent(
  eligibleSubtotalPaise: number,
  tiers: TierProgressEvaluation["tiers"],
): number {
  if (!tiers || tiers.length === 0 || eligibleSubtotalPaise <= 0) return 0;
  const thresholds = tiers.map((t) => toPaise(t.minSubtotal));
  const n = thresholds.length;

  for (let i = n - 1; i >= 0; i--) {
    if (eligibleSubtotalPaise >= thresholds[i]) {
      if (i === n - 1) return 100;
      const segStart = ((i + 1) / n) * 100;
      const segEnd = ((i + 2) / n) * 100;
      const span = Math.max(1, thresholds[i + 1] - thresholds[i]);
      const frac = Math.min(1, (eligibleSubtotalPaise - thresholds[i]) / span);
      return Math.round(segStart + frac * (segEnd - segStart));
    }
  }

  const firstThreshold = Math.max(1, thresholds[0]);
  const firstSegmentMax = 100 / n;
  return Math.round(Math.min(1, eligibleSubtotalPaise / firstThreshold) * firstSegmentMax);
}

export function TierProgressBar({
  evaluation,
  projectedHint,
  compact = false,
}: TierProgressBarProps) {
  if (!evaluation.enabled || !evaluation.showProgressBar || evaluation.tiers.length === 0) {
    return null;
  }

  const visualPct = computeVisualPercent(evaluation.eligibleSubtotalPaise, evaluation.tiers);

  return (
    <div
      className={`rounded-xl border border-neutral-200 bg-white/90 ${
        compact ? "p-2.5 sm:p-3" : "p-3 sm:p-3.5"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#14532D]">
          {evaluation.heading}
        </span>
        {evaluation.activeTier ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-bold text-[#14532D]">
            <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />
            <span>{evaluation.activeTier.discountPercentage}% OFF active</span>
          </span>
        ) : null}
      </div>

      {/* Native accessible progressbar */}
      <div className="relative mb-2.5">
        <progress
          className="riotous-tier-progress"
          max={100}
          value={visualPct}
          aria-label={evaluation.heading}
          aria-valuetext={evaluation.statusMessage}
        />
      </div>

      {/* Circular milestone indicators */}
      <div
        className="grid gap-1.5"
        style={{
          gridTemplateColumns: `repeat(${Math.min(4, evaluation.tiers.length)}, minmax(0, 1fr))`,
        }}
      >
        {evaluation.tiers.map((tier) => (
          <div
            key={tier.id}
            className="flex flex-col items-center text-center min-w-0"
          >
            <div className="flex items-center justify-center gap-1">
              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold transition-colors ${
                  tier.unlocked
                    ? "border-[#16A34A] bg-[#16A34A] text-white"
                    : "border-neutral-300 bg-neutral-100 text-neutral-500"
                }`}
                aria-hidden="true"
              >
                {tier.unlocked ? <Check className="h-2.5 w-2.5 stroke-[3]" /> : "•"}
              </span>
              <span
                className={`text-[11px] sm:text-xs font-extrabold truncate ${
                  tier.unlocked ? "text-[#14532D]" : "text-neutral-600"
                }`}
              >
                {tier.discountPercentage}% OFF
              </span>
            </div>
            <span className="text-[10px] sm:text-[11px] font-medium text-neutral-500 truncate mt-0.5">
              {formatInrAmount(tier.minSubtotal)}
            </span>
          </div>
        ))}
      </div>

      <p className="mt-2 text-[11px] sm:text-xs font-semibold text-[#14532D] leading-snug">
        {evaluation.statusMessage}
      </p>

      {projectedHint && (
        <p className="mt-1 text-[11px] font-medium text-neutral-600 leading-snug">
          {projectedHint}
        </p>
      )}
    </div>
  );
}
