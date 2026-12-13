// Accessible ticket card + live-region copy status follows Modern Web Guidance copy-button and motion patterns
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Copy } from "lucide-react";
import {
  DEFAULT_COUPON_UI,
  formatInrAmount,
  type CouponUiConfig,
  type TierProgressEvaluation,
} from "@/lib/coupon-engine";
import { TierProgressBar } from "@/components/coupons/tier-progress-bar";
import { trackCouponCopied } from "@/lib/visitor-tracker";

export interface TicketOfferDisplay {
  code: string;
  discountLabel: string;
  title: string;
  projectedPrice: number | null;
  projectedSavings: number | null;
  minimumOrderValue: number;
  minimumQuantity: number;
  firstOrderOnly: boolean;
  requiresCondition: boolean;
  /** True when shopper's current bag OR single item qty already satisfies conditions */
  isCurrentlySatisfied: boolean;
  conditionSummary?: string | null;
  ui?: CouponUiConfig;
}

interface CouponTicketCardProps {
  offer: TicketOfferDisplay;
  totalOfferCount?: number;
  tierEvaluation?: TierProgressEvaluation | null;
  projectedTierHint?: string | null;
  onViewAllOffers?: () => void;
  cutoutBgColor?: string;
  isPreview?: boolean;
}

function DiscountTicketSvg({ color }: { color: string }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 1 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 1 0 0-4Z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9 15l6-6"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="9.5" cy="9.5" r="1" fill={color} />
      <circle cx="14.5" cy="14.5" r="1" fill={color} />
    </svg>
  );
}

function legacyCopyText(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;inset-inline-start:-9999px;opacity:0;";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

export function CouponTicketCard({
  offer,
  totalOfferCount = 1,
  tierEvaluation,
  projectedTierHint,
  onViewAllOffers,
  cutoutBgColor = "#FFFFFF",
  isPreview = false,
}: CouponTicketCardProps) {
  const ui = offer.ui || DEFAULT_COUPON_UI;
  const bgColor = ui.bgColor || DEFAULT_COUPON_UI.bgColor;
  const borderColor = ui.borderColor || DEFAULT_COUPON_UI.borderColor;
  const textColor = ui.textColor || DEFAULT_COUPON_UI.textColor;
  const highlightLabel = ui.highlightLabel || DEFAULT_COUPON_UI.highlightLabel;
  const shineEnabled = ui.shineEnabled !== false;

  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAnnouncedRef = useRef("");

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    if (timerRef.current) clearTimeout(timerRef.current);

    let ok = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(offer.code);
        ok = true;
      } else {
        ok = legacyCopyText(offer.code);
      }
    } catch {
      ok = legacyCopyText(offer.code);
    }

    const msg = ok
      ? `Copied coupon code ${offer.code}. Apply your code at checkout.`
      : `Could not copy ${offer.code}. Please select and copy manually.`;
    const nextAnnouncement = msg === lastAnnouncedRef.current ? `${msg}\u00A0` : msg;
    lastAnnouncedRef.current = nextAnnouncement;
    setAnnouncement(nextAnnouncement);

    if (ok) {
      setCopyFailed(false);
      setCopied(true);
      if (!isPreview) {
        trackCouponCopied({ couponCode: offer.code });
      }
    } else {
      setCopied(false);
      setCopyFailed(true);
    }

    timerRef.current = setTimeout(() => {
      setCopied(false);
      setCopyFailed(false);
      setAnnouncement("");
    }, 2000);
  };

  let conditionalSuffix = "";
  if (!offer.isCurrentlySatisfied && offer.requiresCondition) {
    if (offer.minimumOrderValue > 0) {
      conditionalSuffix = `on orders ${formatInrAmount(offer.minimumOrderValue)} or more`;
    } else if (offer.minimumQuantity > 1) {
      conditionalSuffix = `when buying ${offer.minimumQuantity}+ items`;
    } else if (offer.firstOrderOnly) {
      conditionalSuffix = "on your first order";
    }
  }

  return (
    <section
      aria-label="Best Coupon Offer"
      style={{
        backgroundColor: bgColor,
        borderColor,
        color: textColor,
      }}
      className="relative mt-3.5 rounded-[14px] border-[1.5px] border-dashed p-3.5 sm:p-4 overflow-visible shadow-2xs"
    >
      {/* Compositor-only shine sweep clipped to rounded radius; disabled under prefers-reduced-motion */}
      {shineEnabled && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-[13px]"
        >
          <div className="riotous-ticket-shine" />
        </div>
      )}

      {/* Top Section: Header + Dynamic Best Price */}
      <div className="relative z-10 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider">
            <DiscountTicketSvg color={borderColor} />
            <span>{highlightLabel}</span>
          </span>
          {totalOfferCount > 1 && (
            <span
              style={{ borderColor: `${borderColor}40` }}
              className="rounded-full border bg-white/80 px-2 py-0.5 text-[10px] font-bold"
            >
              {totalOfferCount} offers
            </span>
          )}
        </div>

        {offer.projectedPrice !== null && offer.projectedSavings !== null ? (
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <p className="text-lg sm:text-xl font-black tracking-tight leading-tight">
                Get it for {formatInrAmount(offer.projectedPrice, true)}
              </p>
              {conditionalSuffix && (
                <span className="text-xs font-semibold opacity-90">{conditionalSuffix}</span>
              )}
            </div>
            <p className="text-xs sm:text-[13px] font-bold opacity-95">
              Save {formatInrAmount(offer.projectedSavings, true)} extra · {offer.discountLabel}
            </p>
          </div>
        ) : (
          <div className="space-y-0.5">
            <p className="text-base sm:text-lg font-black tracking-tight leading-tight">
              {offer.discountLabel} · {offer.title}
            </p>
          </div>
        )}

        <p className="text-[11px] sm:text-xs font-medium opacity-80 leading-snug">
          {offer.conditionSummary ||
            (offer.minimumOrderValue > 0
              ? `Min. order ${formatInrAmount(offer.minimumOrderValue)}`
              : "No minimum order required")}
        </p>
      </div>

      {/* Perforated Ticket Cutouts & Dashed Divider */}
      <div className="relative z-10 -mx-3.5 sm:-mx-4 my-3 flex items-center" aria-hidden="true">
        <span
          style={{
            backgroundColor: cutoutBgColor,
            borderColor,
          }}
          className="h-4 w-2 shrink-0 rounded-r-full border-y-[1.5px] border-r-[1.5px] border-dashed -ml-[1.5px]"
        />
        <span
          style={{ borderColor }}
          className="flex-1 border-t-[1.5px] border-dashed opacity-75"
        />
        <span
          style={{
            backgroundColor: cutoutBgColor,
            borderColor,
          }}
          className="h-4 w-2 shrink-0 rounded-l-full border-y-[1.5px] border-l-[1.5px] border-dashed -mr-[1.5px]"
        />
      </div>

      {/* Screen reader status region outside interactive controls */}
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>

      {/* Code + Copy Action + View All Offers */}
      <div className="relative z-10 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 min-w-0 text-xs sm:text-sm">
            <span className="font-semibold opacity-85 shrink-0">Code:</span>
            <span className="font-mono font-extrabold tracking-wider truncate rounded bg-white/80 px-2 py-0.5 border border-black/10">
              {offer.code}
            </span>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            aria-label={copied ? `Copied ${offer.code}` : `Copy code ${offer.code}`}
            data-copied={copied ? "" : undefined}
            style={{
              backgroundColor: copied ? textColor : borderColor,
              color: "#FFFFFF",
            }}
            className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold shadow-2xs transition-transform active:scale-[0.98] hover:opacity-95 cursor-pointer"
          >
            {copied ? (
              <>
                <span>Copied</span>
                <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.75]" aria-hidden="true" />
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{copyFailed ? "Try again" : "Copy code"}</span>
              </>
            )}
          </button>
        </div>

        {/* Tier Progress Bar when Tier Discounts Campaign is Active */}
        {tierEvaluation && tierEvaluation.enabled && tierEvaluation.showProgressBar && (
          <TierProgressBar evaluation={tierEvaluation} projectedHint={projectedTierHint} compact />
        )}

        {/* Footer row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] sm:text-xs">
          <span className="opacity-75 font-medium">Apply code at checkout.</span>
          {onViewAllOffers && !isPreview && (
            <button
              type="button"
              onClick={onViewAllOffers}
              className="inline-flex items-center gap-1 font-extrabold underline underline-offset-2 hover:opacity-80 cursor-pointer"
            >
              <span>View all offers</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
