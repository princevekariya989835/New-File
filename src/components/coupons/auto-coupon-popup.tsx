import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useLocation } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, X } from "lucide-react";
import { toast } from "sonner";
import {
  getPublicCouponPopupData,
  trackCouponPopupEvent,
  type PopupFrequency,
  type PopupPosition,
  type PublicCouponPopupData,
} from "@/lib/coupons.functions";
import { trackCouponCopied } from "@/lib/visitor-tracker";

const POPUP_SESSION_KEY = "riotous_auto_coupon_popup_session_v2";
const POPUP_DAY_KEY = "riotous_auto_coupon_popup_day_v2";
const POPUP_VISITOR_KEY = "riotous_auto_coupon_popup_visitor_v2";
const POPUP_CLIENT_SESSION_ID_KEY = "riotous_popup_client_sid_v1";

function isExcludedPopupRoute(pathname: string): boolean {
  const path = (pathname || "/").toLowerCase();
  return (
    path.startsWith("/admin") ||
    path.startsWith("/checkout") ||
    path.includes("/payment") ||
    path.startsWith("/pay") ||
    path.startsWith("/auth")
  );
}

function matchesAllowedPages(pathname: string, mode: string, allowedPages: string[]): boolean {
  if (mode !== "specific_pages") return true;
  if (!Array.isArray(allowedPages) || allowedPages.length === 0) return false;
  const normalized = (pathname || "/").toLowerCase().replace(/\/+$/, "") || "/";
  return allowedPages.some((pattern) => {
    const p =
      String(pattern || "")
        .trim()
        .toLowerCase()
        .replace(/\/+$/, "") || "/";
    if (p === "/") return normalized === "/";
    if (p.endsWith("*")) {
      const prefix = p.slice(0, -1).replace(/\/+$/, "");
      return normalized === prefix || normalized.startsWith(`${prefix}/`);
    }
    return normalized === p || normalized.startsWith(`${p}/`);
  });
}

function hasShownForFrequency(frequency: PopupFrequency): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (frequency === "every_visit") return false;
    if (frequency === "once_per_session") {
      return window.sessionStorage.getItem(POPUP_SESSION_KEY) === "1";
    }
    if (frequency === "once_per_day") {
      const raw = window.localStorage.getItem(POPUP_DAY_KEY);
      if (!raw) return false;
      const ts = Number(raw);
      return Number.isFinite(ts) && Date.now() - ts < 24 * 60 * 60 * 1000;
    }
    if (frequency === "once_per_visitor") {
      return window.localStorage.getItem(POPUP_VISITOR_KEY) === "1";
    }
  } catch {
    return false;
  }
  return false;
}

function markShownForFrequency(frequency: PopupFrequency): void {
  if (typeof window === "undefined") return;
  try {
    if (frequency === "once_per_session") {
      window.sessionStorage.setItem(POPUP_SESSION_KEY, "1");
    } else if (frequency === "once_per_day") {
      window.localStorage.setItem(POPUP_DAY_KEY, String(Date.now()));
    } else if (frequency === "once_per_visitor") {
      window.localStorage.setItem(POPUP_VISITOR_KEY, "1");
    }
  } catch {
    /* ignore storage limits */
  }
}

function getClientPopupSessionId(): string {
  if (typeof window === "undefined") return "ssr";
  try {
    const existing = window.sessionStorage.getItem(POPUP_CLIENT_SESSION_ID_KEY);
    if (existing) return existing;
    const sid = `ps_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    window.sessionStorage.setItem(POPUP_CLIENT_SESSION_ID_KEY, sid);
    return sid;
  } catch {
    return `ps_${Date.now()}`;
  }
}

function getContainerPositionClasses(position: PopupPosition): string {
  switch (position) {
    case "bottom-left":
      return "fixed bottom-[74px] left-3 right-3 sm:bottom-6 sm:left-6 sm:right-auto z-40 mx-auto max-w-[380px] sm:w-[372px]";
    case "bottom-center":
      return "fixed bottom-[74px] left-3 right-3 sm:bottom-6 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-40 mx-auto max-w-[380px] sm:w-[372px]";
    case "top-right":
      return "fixed top-16 left-3 right-3 sm:top-20 sm:right-6 sm:left-auto z-40 mx-auto max-w-[380px] sm:w-[372px]";
    case "center":
      return "fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[calc(100vw-24px)] max-w-[390px]";
    case "bottom-right":
    default:
      return "fixed bottom-[74px] left-3 right-3 sm:bottom-6 sm:right-6 sm:left-auto z-40 mx-auto max-w-[380px] sm:w-[372px]";
  }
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
  subheading?: string | null;
  description: string;
  code: string;
  discountLabel: string;
  conditionText?: string | null;
  copyButtonText?: string;
  imageUrl?: string | null;
  bgColor?: string;
  headingColor?: string;
  descriptionColor?: string;
  buttonColor?: string;
  buttonTextColor?: string;
  couponBoxColor?: string;
  showProgressBar?: boolean;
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
  subheading = "LIMITED TIME DROP",
  description,
  code,
  discountLabel,
  conditionText,
  copyButtonText = "Copy Code",
  imageUrl,
  bgColor = "#FFFFFF",
  headingColor = "#09090B",
  descriptionColor = "#52525B",
  buttonColor = "#09090B",
  buttonTextColor = "#FFFFFF",
  couponBoxColor = "#F4F4F5",
  showProgressBar = true,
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
      style={{ backgroundColor: bgColor, color: headingColor }}
      className={`relative overflow-hidden rounded-2xl border border-black/12 shadow-[0_22px_50px_-14px_rgba(0,0,0,0.22)] ${
        isPreview ? "" : exiting ? "riotous-auto-popup-exit" : "riotous-auto-popup-enter"
      }`}
    >
      {/* Optional Promotional Header Image */}
      {imageUrl && (
        <div className="relative h-28 w-full overflow-hidden border-b border-black/10 bg-neutral-100">
          <img src={imageUrl} alt={heading} className="h-full w-full object-cover" loading="lazy" />
        </div>
      )}

      <div className="p-5 sm:p-6 space-y-3.5">
        {/* Top Eyebrow & Close Button */}
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-[10px] font-bold uppercase tracking-[0.22em]"
            style={{ color: descriptionColor }}
          >
            {subheading || "LIMITED TIME OFFER"}
          </span>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close coupon popup"
              data-testid="auto-coupon-popup-close"
              style={{ color: descriptionColor }}
              className="-mr-2 -mt-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Hero Focus: Discount Amount + Editorial Headline */}
        <div className="space-y-1.5">
          <p
            data-testid="auto-coupon-popup-discount"
            className="font-display text-3xl sm:text-[34px] font-black uppercase leading-none tracking-tight text-brand-red"
          >
            {discountLabel}
          </p>
          <h2
            style={{ color: headingColor }}
            className="font-display text-base sm:text-lg font-extrabold uppercase leading-snug tracking-tight"
          >
            {heading}
          </h2>
          {description && (
            <p style={{ color: descriptionColor }} className="text-xs leading-relaxed">
              {description}
            </p>
          )}
          {conditionText && (
            <p style={{ color: descriptionColor }} className="text-[11px] font-medium opacity-80">
              {conditionText}
            </p>
          )}
        </div>

        {/* Dashed Coupon Box + Prominent Copy CTA */}
        <div
          style={{ backgroundColor: couponBoxColor }}
          className="flex items-center justify-between gap-2.5 rounded-xl border border-dashed border-black/25 px-3.5 py-2.5"
        >
          <span
            data-testid="auto-coupon-popup-code"
            style={{ color: headingColor }}
            className="min-w-0 truncate font-mono text-sm sm:text-base font-black tracking-[0.16em] select-all"
          >
            {code}
          </span>

          <button
            type="button"
            onClick={onCopy}
            data-testid="auto-coupon-popup-copy"
            style={{ backgroundColor: buttonColor, color: buttonTextColor }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold uppercase tracking-wider shadow-xs transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                {copyButtonText || "Copy Code"}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Subtle Countdown Progress Bar */}
      {showProgressBar && (
        <div className="h-1 w-full bg-black/8 overflow-hidden" aria-hidden="true">
          <div
            key={progressKey}
            className="h-full w-full riotous-popup-progress-bar"
            style={
              {
                backgroundColor: buttonColor,
                "--riotous-popup-duration": `${durationMs}ms`,
              } as CSSProperties
            }
          />
        </div>
      )}
    </div>
  );
}

export function AutoCouponPopup() {
  const location = useLocation();
  const pathname = location.pathname || "/";
  const isExcluded = isExcludedPopupRoute(pathname);

  const fetchPopupFn = useServerFn(getPublicCouponPopupData);
  const trackPopupEventFn = useServerFn(trackCouponPopupEvent);
  const fetchPopupRef = useRef(fetchPopupFn);
  const trackEventRef = useRef(trackPopupEventFn);
  fetchPopupRef.current = fetchPopupFn;
  trackEventRef.current = trackPopupEventFn;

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

  // Immediately hide if shopper enters checkout, payment, admin, or auth
  useEffect(() => {
    if (isExcluded && visible) {
      dismissPopup(true);
    }
  }, [isExcluded, visible, dismissPopup]);

  useEffect(() => {
    if (typeof window === "undefined" || isExcluded) return;
    if (fetchAttemptedRef.current) return;

    let cancelled = false;
    let initialWaitTimer: ReturnType<typeof setTimeout> | null = null;
    let delayDisplayTimer: ReturnType<typeof setTimeout> | null = null;

    const triggerPopupLoad = () => {
      initialWaitTimer = setTimeout(async () => {
        if (cancelled) return;
        fetchAttemptedRef.current = true;
        try {
          const data = await fetchPopupRef.current();
          if (cancelled || !data?.enabled || !data?.coupon?.code) return;
          if (data.coupon.expiresAt && new Date(data.coupon.expiresAt).getTime() < Date.now()) {
            return;
          }

          const currentPath = window.location.pathname || "/";
          if (isExcludedPopupRoute(currentPath)) return;
          if (!matchesAllowedPages(currentPath, data.pageVisibilityMode, data.allowedPages)) return;

          const isMobileViewport = window.innerWidth < 768;
          if (isMobileViewport && !data.showOnMobile) return;
          if (!isMobileViewport && !data.showOnDesktop) return;

          if (hasShownForFrequency(data.frequency)) return;

          const delayMs = Math.max(0, Math.min(30, Number(data.delaySeconds ?? 1))) * 1000;
          delayDisplayTimer = setTimeout(() => {
            if (cancelled) return;
            if (isExcludedPopupRoute(window.location.pathname)) return;
            if (hasShownForFrequency(data.frequency)) return;

            markShownForFrequency(data.frequency);
            setPopupData(data);
            setProgressKey((k) => k + 1);
            setVisible(true);
            setAnnouncement(
              `Special offer: ${data.coupon!.discountLabel}. ${data.heading}. Coupon code ${data.coupon!.code}.`,
            );

            // Track real impression event
            trackEventRef
              .current({
                data: {
                  eventType: "impression",
                  couponId: data.coupon!.id,
                  couponCode: data.coupon!.code,
                  sessionId: getClientPopupSessionId(),
                  pagePath: window.location.pathname,
                  deviceType: isMobileViewport ? "mobile" : "desktop",
                },
              })
              .catch(() => {});

            const durationMs =
              Math.max(2, Math.min(30, Number(data.displayDurationSeconds) || 5)) * 1000;
            autoDismissTimerRef.current = setTimeout(() => {
              dismissPopup(false);
            }, durationMs);
          }, delayMs);
        } catch {
          /* Silent non-blocking storefront handling */
        }
      }, 300);
    };

    if (document.readyState === "complete") {
      triggerPopupLoad();
    } else {
      window.addEventListener("load", triggerPopupLoad, { once: true });
    }

    return () => {
      cancelled = true;
      if (initialWaitTimer) clearTimeout(initialWaitTimer);
      if (delayDisplayTimer) clearTimeout(delayDisplayTimer);
      window.removeEventListener("load", triggerPopupLoad);
    };
  }, [isExcluded, dismissPopup]);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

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
    const isMobileViewport = typeof window !== "undefined" ? window.innerWidth < 768 : false;
    trackEventRef
      .current({
        data: {
          eventType: "copy",
          couponId: popupData?.coupon?.id || null,
          couponCode: code,
          sessionId: getClientPopupSessionId(),
          pagePath: typeof window !== "undefined" ? window.location.pathname : "/",
          deviceType: isMobileViewport ? "mobile" : "desktop",
        },
      })
      .catch(() => {});

    const customSuccess = popupData?.successNotificationText || "Coupon code copied!";
    if (ok) {
      setCopied(true);
      toast.success(`${customSuccess} (${code})`);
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
      {popupData.popupPosition === "center" && (
        <div
          aria-hidden="true"
          onClick={() => dismissPopup(false)}
          className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px]"
        />
      )}
      <aside
        role="region"
        aria-label="Automatic coupon offer"
        className={`${getContainerPositionClasses(popupData.popupPosition)} pointer-events-auto`}
      >
        <CouponPopupCard
          heading={popupData.heading}
          subheading={popupData.subheading}
          description={popupData.description}
          code={popupData.coupon.code}
          discountLabel={popupData.discountDisplayText || popupData.coupon.discountLabel}
          conditionText={popupData.coupon.conditionText}
          copyButtonText={popupData.copyButtonText}
          imageUrl={popupData.imageUrl}
          bgColor={popupData.bgColor}
          headingColor={popupData.headingColor}
          descriptionColor={popupData.descriptionColor}
          buttonColor={popupData.buttonColor}
          buttonTextColor={popupData.buttonTextColor}
          couponBoxColor={popupData.couponBoxColor}
          showProgressBar={popupData.showProgressBar}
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
