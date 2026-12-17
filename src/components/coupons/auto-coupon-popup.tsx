import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useLocation } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, Ticket, X } from "lucide-react";
import { toast } from "sonner";
import {
  getPublicCouponPopupData,
  type PublicCouponPopupData,
} from "@/lib/coupons.functions";
import { trackCouponCopied } from "@/lib/visitor-tracker";

const POPUP_SESSION_KEY = "riotous_auto_coupon_popup_shown_v1";

function isExcludedPopupRoute(pathname: string): boolean {
  const path = (pathname || "/").toLowerCase();
  return (
    path.startsWith("/admin") ||
    path.startsWith("/checkout") ||
    path.includes("/payment") ||
    path.startsWith("/pay")
  );
}

function legacyCopyText(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText =
    "position:fixed;inset-block-start:0;inset-inline-start:-9999px;opacity:0;";
  document.body.append(field);
  field.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  field.remove();
  previousFocus?.focus?.({ preventScroll: true });
  return ok;
}

async function copyCouponCodeSafely(code: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(code);
      return true;
    } catch {
      return legacyCopyText(code);
    }
  }
  return legacyCopyText(code);
}

export interface CouponPopupCardProps {
  heading: string;
  description: string;
  code: string;
  discountLabel: string;
  conditionText?: string | null;
  displayDurationSeconds: number;
  copied?: boolean;
  exiting?: boolean;
  progressKey?: number | string;
  isPreview?: boolean;
  onCopy: () => void;
  onClose?: () => void;
}

export function CouponPopupCard({
  heading,
  description,
  code,
  discountLabel,
  conditionText,
  displayDurationSeconds,
  copied = false,
  exiting = false,
  progressKey = 0,
  isPreview = false,
  onCopy,
  onClose,
}: CouponPopupCardProps) {
  const durationMs = Math.max(2, Math.min(30, displayDurationSeconds || 5)) * 1000;

  return (
    <div
      data-testid={isPreview ? "coupon-popup-preview-card" : "auto-coupon-popup"}
      className={`relative overflow-hidden rounded-2xl border border-black/15 bg-white text-black shadow-[0_18px_45px_-12px_rgba(0,0,0,0.28)] ${
        isPreview
          ? ""
          : exiting
            ? "riotous-auto-popup-exit"
            : "riotous-auto-popup-enter"
      }`}
    >
      <div className="p-4 sm:p-5 space-y-3">
        {/* Top Row: Drop Badge + Discount + Close Button */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-black px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
              <Ticket className="h-3 w-3 text-brand-red" aria-hidden="true" />
              RIOTOUS DROP
            </span>
            <span className="inline-flex items-center rounded-full bg-brand-red px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
              {discountLabel}
            </span>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close coupon popup"
              data-testid="auto-coupon-popup-close"
              className="-mr-1.5 -mt-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Offer Heading & Description */}
        <div className="space-y-1">
          <h2 className="font-display text-base sm:text-lg font-black uppercase leading-tight tracking-tight text-black">
            {heading}
          </h2>
          {description && (
            <p className="text-xs leading-relaxed text-neutral-600">{description}</p>
          )}
          {conditionText && (
            <p className="text-[11px] font-medium text-neutral-500">{conditionText}</p>
          )}
        </div>

        {/* Dashed Coupon Container + Copy CTA */}
        <div className="flex items-center justify-between gap-2.5 rounded-xl border-2 border-dashed border-black/30 bg-neutral-50 px-3.5 py-2.5">
          <div className="min-w-0 flex items-center gap-2">
            <Copy className="h-3.5 w-3.5 shrink-0 text-neutral-400" aria-hidden="true" />
            <span
              data-testid="auto-coupon-popup-code"
              className="truncate font-mono text-sm sm:text-base font-black tracking-[0.14em] text-black select-all"
            >
              {code}
            </span>
          </div>

          <button
            type="button"
            onClick={onCopy}
            data-testid="auto-coupon-popup-copy"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-brand-red px-3.5 text-xs font-bold uppercase tracking-wide text-white shadow-xs transition-colors hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy Code
              </>
            )}
          </button>
        </div>
      </div>

      {/* Bottom Countdown Progress Bar */}
      <div
        className="h-1 w-full bg-neutral-100 overflow-hidden"
        aria-hidden="true"
      >
        <div
          key={progressKey}
          className="h-full w-full bg-brand-red riotous-popup-progress-bar"
          style={
            {
              "--riotous-popup-duration": `${durationMs}ms`,
            } as CSSProperties
          }
        />
      </div>
    </div>
  );
}

export function AutoCouponPopup() {
  const location = useLocation();
  const pathname = location.pathname || "/";
  const isExcluded = isExcludedPopupRoute(pathname);
  const fetchPopupFn = useServerFn(getPublicCouponPopupData);
  const fetchPopupRef = useRef(fetchPopupFn);
  fetchPopupRef.current = fetchPopupFn;

  const [popupData, setPopupData] = useState<PublicCouponPopupData | null>(null);
  const [visible, setVisible] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [progressKey, setProgressKey] = useState(0);

  const autoDismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitAnimationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fetchAttemptedRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (autoDismissTimerRef.current) {
      clearTimeout(autoDismissTimerRef.current);
      autoDismissTimerRef.current = null;
    }
    if (exitAnimationTimerRef.current) {
      clearTimeout(exitAnimationTimerRef.current);
      exitAnimationTimerRef.current = null;
    }
  }, []);

  const dismissPopup = useCallback(
    (immediate = false) => {
      clearTimers();
      if (immediate) {
        setExiting(false);
        setVisible(false);
        return;
      }
      setExiting(true);
      exitAnimationTimerRef.current = setTimeout(() => {
        setExiting(false);
        setVisible(false);
      }, 190);
    },
    [clearTimers],
  );

  // Immediately hide if user navigates into checkout, payment, or admin
  useEffect(() => {
    if (isExcluded && visible) {
      dismissPopup(true);
    }
  }, [isExcluded, visible, dismissPopup]);

  // Fetch & show once per browsing session after page load completes
  useEffect(() => {
    if (typeof window === "undefined" || isExcluded) return;

    try {
      if (window.sessionStorage.getItem(POPUP_SESSION_KEY) === "1") {
        return;
      }
    } catch {
      /* ignore sessionStorage access errors */
    }

    if (fetchAttemptedRef.current) return;

    let cancelled = false;
    let loadTimer: ReturnType<typeof setTimeout> | null = null;

    const triggerPopupLoad = () => {
      loadTimer = setTimeout(async () => {
        if (cancelled) return;
        fetchAttemptedRef.current = true;
        try {
          const data = await fetchPopupRef.current();
          if (cancelled || !data?.enabled || !data?.coupon?.code) return;
          if (
            data.coupon.expiresAt &&
            new Date(data.coupon.expiresAt).getTime() < Date.now()
          ) {
            return;
          }
          if (isExcludedPopupRoute(window.location.pathname)) return;

          try {
            if (window.sessionStorage.getItem(POPUP_SESSION_KEY) === "1") return;
            window.sessionStorage.setItem(POPUP_SESSION_KEY, "1");
          } catch {
            /* ignore */
          }

          setPopupData(data);
          setProgressKey((k) => k + 1);
          setVisible(true);
          setAnnouncement(
            `Special offer: ${data.heading}. Coupon code ${data.coupon.code} for ${data.coupon.discountLabel}.`,
          );

          const durationMs =
            Math.max(2, Math.min(30, Number(data.displayDurationSeconds) || 5)) * 1000;
          autoDismissTimerRef.current = setTimeout(() => {
            dismissPopup(false);
          }, durationMs);
        } catch {
          /* Silent failure on storefront popup */
        }
      }, 650);
    };

    if (document.readyState === "complete") {
      triggerPopupLoad();
    } else {
      window.addEventListener("load", triggerPopupLoad, { once: true });
    }

    return () => {
      cancelled = true;
      if (loadTimer) clearTimeout(loadTimer);
      window.removeEventListener("load", triggerPopupLoad);
    };
  }, [isExcluded, dismissPopup]);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  // Allow Esc key to dismiss while open
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        dismissPopup(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, dismissPopup]);

  const handleCopy = async () => {
    const code = popupData?.coupon?.code;
    if (!code) return;
    const ok = await copyCouponCodeSafely(code);
    trackCouponCopied({ couponCode: code });
    if (ok) {
      setCopied(true);
      toast.success(`Coupon code ${code} copied! Apply it at checkout.`);
    } else {
      toast.info(`Use code ${code} at checkout.`);
    }
    dismissPopup(true);
  };

  if (isExcluded || !visible || !popupData?.coupon) {
    return (
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>
    );
  }

  return (
    <>
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>
      <aside
        role="region"
        aria-label="Automatic coupon offer"
        className="fixed bottom-[74px] left-3 right-3 sm:bottom-6 sm:left-6 sm:right-auto z-40 mx-auto max-w-[390px] sm:w-[372px] pointer-events-auto"
      >
        <CouponPopupCard
          heading={popupData.heading}
          description={popupData.description}
          code={popupData.coupon.code}
          discountLabel={popupData.coupon.discountLabel}
          conditionText={popupData.coupon.conditionText}
          displayDurationSeconds={popupData.displayDurationSeconds}
          copied={copied}
          exiting={exiting}
          progressKey={progressKey}
          onCopy={handleCopy}
          onClose={() => dismissPopup(false)}
        />
      </aside>
    </>
  );
}
