// Modal / mobile bottom-sheet uses native <dialog> top layer, overscroll-behavior & swipe-down per Modern Web Guidance
import { useEffect, useRef, useState } from "react";
import { Check, Copy, Sparkles, Tag, Ticket, X } from "lucide-react";
import { formatInrAmount } from "@/lib/coupon-engine";
import { trackCouponCopied } from "@/lib/visitor-tracker";
import type { PublicCheckoutCoupon, PublicProductCoupon } from "@/lib/coupons.functions";

export type OfferSheetItem = PublicProductCoupon & {
  eligible?: boolean;
  estimatedDiscount?: number;
  unmetReason?: string | null;
  shortfall?: number;
};

interface OffersDrawerModalProps {
  open: boolean;
  onClose: () => void;
  offers: OfferSheetItem[];
  subtitle?: string;
  appliedCode?: string | null;
  onApplyCode?: (code: string) => void;
  onCopySuccess?: (code: string) => void;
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

export function OffersDrawerModal({
  open,
  onClose,
  offers,
  subtitle = "Copy a code and apply it at checkout.",
  appliedCode,
  onApplyCode,
  onCopySuccess,
}: OffersDrawerModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAnnouncedRef = useRef("");
  const dragStartYRef = useRef<number | null>(null);
  const outsidePressRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setDragOffsetY(0);
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          /* ignore if already open or unmounted */
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      setDragOffsetY(0);
      onClose();
    };

    const handleCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };

    // Light dismiss fallback for Safari where closedby="any" may not be supported
    const isOutside = (e: PointerEvent) => {
      const panel = dialog.querySelector("[data-offers-panel]");
      if (!panel) return false;
      const r = panel.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    const onPointerDown = (e: PointerEvent) => {
      outsidePressRef.current = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (outsidePressRef.current && isOutside(e)) {
        onClose();
      }
      outsidePressRef.current = false;
    };

    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);

    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const announce = (msg: string) => {
    const next = msg === lastAnnouncedRef.current ? `${msg}\u00A0` : msg;
    lastAnnouncedRef.current = next;
    setStatusMessage(next);
  };

  const handleCopy = async (offer: OfferSheetItem) => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);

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

    if (ok) {
      setFailedId(null);
      setCopiedId(offer.id);
      announce(`Copied ${offer.code}. Apply your code at checkout.`);
      trackCouponCopied({ couponCode: offer.code });
      onCopySuccess?.(offer.code);
    } else {
      setCopiedId(null);
      setFailedId(offer.id);
      announce(`Could not copy ${offer.code}. Select code manually.`);
    }

    copyTimerRef.current = setTimeout(() => {
      setCopiedId(null);
      setFailedId(null);
      setStatusMessage("");
    }, 2000);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    dragStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null || e.touches.length !== 1) return;
    const delta = e.touches[0].clientY - dragStartYRef.current;
    if (delta > 0) {
      setDragOffsetY(Math.min(180, delta));
    }
  };

  const handleTouchEnd = () => {
    if (dragOffsetY > 72) {
      onClose();
    } else {
      setDragOffsetY(0);
    }
    dragStartYRef.current = null;
  };

  const availableOffers = offers.filter((o) =>
    typeof o.eligible === "boolean" ? o.eligible : !o.requiresCondition,
  );
  const unlockMoreOffers = offers.filter((o) =>
    typeof o.eligible === "boolean" ? !o.eligible : o.requiresCondition,
  );

  const renderOfferCard = (offer: OfferSheetItem, isAvailable: boolean) => {
    const isCopied = copiedId === offer.id;
    const isFailed = failedId === offer.id;
    const isApplied = appliedCode === offer.code;
    const expiryLabel = offer.expiresAt
      ? new Date(offer.expiresAt).toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : null;

    return (
      <li
        key={offer.id}
        className={`rounded-xl border p-3.5 sm:p-4 transition-colors ${
          isAvailable
            ? "border-[#16A34A]/50 bg-[#F0FDF4]/60"
            : "border-neutral-200 bg-white"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-md border border-dashed border-[#16A34A] bg-white px-2 py-0.5 font-mono text-xs font-bold tracking-wider text-[#14532D]">
                <Ticket className="h-3 w-3 text-[#16A34A]" aria-hidden="true" />
                {offer.code}
              </span>
              <span className="text-xs sm:text-sm font-extrabold text-neutral-900">
                {offer.discountLabel}
              </span>
              {offer.highlightBestOffer && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#14532D]">
                  <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                  Best Offer
                </span>
              )}
            </div>

            <p className="text-xs font-semibold text-neutral-800">{offer.title}</p>
            <p className="text-xs text-neutral-600 leading-relaxed">{offer.conditionText}</p>

            {typeof offer.estimatedDiscount === "number" && offer.estimatedDiscount > 0 && (
              <p className="text-xs font-bold text-[#14532D]">
                You save {formatInrAmount(offer.estimatedDiscount)} on your current bag
              </p>
            )}

            {offer.unmetReason && (
              <p className="text-xs font-semibold text-amber-700">{offer.unmetReason}</p>
            )}
            {!offer.unmetReason && !isAvailable && offer.minimumOrderValue > 0 && (
              <p className="text-xs font-medium text-neutral-600">
                Applicable on orders {formatInrAmount(offer.minimumOrderValue)} or more
              </p>
            )}

            <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-[11px] text-neutral-500">
              {offer.maximumDiscount !== null && offer.maximumDiscount > 0 && (
                <span>Max savings: {formatInrAmount(offer.maximumDiscount)}</span>
              )}
              {expiryLabel && <span>Valid until {expiryLabel}</span>}
              <span>{offer.allowStacking ? "Stackable offer" : "One coupon per order"}</span>
            </div>

            {offer.termsAndConditions && (
              <p className="pt-1 text-[11px] text-neutral-500 leading-snug border-t border-neutral-200/70 mt-1.5">
                T&amp;C: {offer.termsAndConditions}
              </p>
            )}
          </div>

          <div className="flex flex-col items-end gap-1.5 shrink-0">
            {onApplyCode && isAvailable ? (
              isApplied ? (
                <span className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#16A34A] bg-[#DCFCE7] px-3 py-1.5 text-xs font-bold text-[#14532D]">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Applied
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onApplyCode(offer.code);
                    onClose();
                  }}
                  className="inline-flex min-h-[36px] items-center justify-center rounded-lg bg-[#16A34A] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#15803D] transition-colors cursor-pointer"
                >
                  Apply
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => handleCopy(offer)}
                aria-label={isCopied ? `Copied ${offer.code}` : `Copy code ${offer.code}`}
                className={`inline-flex min-h-[36px] min-w-[96px] items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  isCopied
                    ? "border-[#14532D] bg-[#14532D] text-white"
                    : isFailed
                      ? "border-brand-red bg-white text-brand-red"
                      : "border-[#16A34A] bg-[#16A34A] text-white hover:bg-[#15803D]"
                }`}
              >
                {isCopied ? (
                  <>
                    <span>Copied</span>
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{isFailed ? "Try again" : "Copy code"}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </li>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="offers-modal-heading"
      className="riotous-offers-dialog fixed inset-0 z-50 m-0 h-full w-full items-end justify-center md:items-center open:flex"
    >
      <div
        data-offers-panel
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={dragOffsetY > 0 ? { transform: `translateY(${dragOffsetY}px)` } : undefined}
        className="riotous-offers-panel relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl md:rounded-2xl border border-neutral-200 bg-white text-neutral-900 shadow-2xl md:max-w-lg"
      >
        {/* Mobile swipe-down drag bar */}
        <div className="flex justify-center pt-2.5 pb-1 md:hidden" aria-hidden="true">
          <span className="h-1.5 w-10 rounded-full bg-neutral-300" />
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h1
              id="offers-modal-heading"
              className="flex items-center gap-2 text-base font-extrabold text-neutral-900"
            >
              <Tag className="h-4 w-4 text-[#16A34A] shrink-0" aria-hidden="true" />
              <span>Available Offers</span>
            </h1>
            <p className="text-xs text-neutral-500 mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close offers dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <span className="sr-only" role="status" aria-live="polite">
          {statusMessage}
        </span>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-5">
          {offers.length === 0 ? (
            <div className="py-10 text-center text-sm text-neutral-500">
              No public offers are currently active. Check back soon.
            </div>
          ) : (
            <>
              {availableOffers.length > 0 && (
                <section aria-labelledby="offers-available-group">
                  <h2
                    id="offers-available-group"
                    className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-[#14532D]"
                  >
                    Available Offers ({availableOffers.length})
                  </h2>
                  <ul className="space-y-3">
                    {availableOffers.map((o) => renderOfferCard(o, true))}
                  </ul>
                </section>
              )}

              {unlockMoreOffers.length > 0 && (
                <section aria-labelledby="offers-unlock-group">
                  <h2
                    id="offers-unlock-group"
                    className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-neutral-600"
                  >
                    Unlock More Offers ({unlockMoreOffers.length})
                  </h2>
                  <ul className="space-y-3">
                    {unlockMoreOffers.map((o) => renderOfferCard(o, false))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>

        <div className="border-t border-neutral-200 bg-neutral-50 px-4 py-2.5 sm:px-5 flex items-center justify-between text-[11px] text-neutral-600">
          <span>Copying a code saves it to clipboard; apply it at checkout.</span>
          <button
            type="button"
            onClick={onClose}
            className="font-bold text-neutral-900 underline underline-offset-2 ml-3 shrink-0 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}
