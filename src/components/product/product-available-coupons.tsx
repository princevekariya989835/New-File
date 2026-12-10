// Accessible copy button with outside role="status" live region and fallback follows Modern Web Guidance copy-button and accessibility patterns
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, Tag } from "lucide-react";
import { getPublicProductCoupons, type PublicProductCoupon } from "@/lib/coupons.functions";

interface ProductAvailableCouponsProps {
  productId: string;
  productHandle: string;
  category?: string | null;
  variantPrice?: number | null;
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

export function ProductAvailableCoupons({
  productId,
  productHandle,
  category,
  variantPrice,
}: ProductAvailableCouponsProps) {
  const getCouponsFn = useServerFn(getPublicProductCoupons);

  const { data: coupons = [] } = useQuery<PublicProductCoupon[]>({
    queryKey: [
      "public",
      "product-coupons",
      productId,
      productHandle,
      category || "",
      variantPrice ?? null,
    ],
    queryFn: () =>
      getCouponsFn({
        data: {
          productId,
          productHandle,
          category: category || null,
          variantPrice: variantPrice ?? null,
        },
      }),
    enabled: Boolean(productId || productHandle),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [statusAnnouncement, setStatusAnnouncement] = useState("");
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAnnouncementRef = useRef("");

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  if (!coupons || coupons.length === 0) {
    return null;
  }

  const announce = (msg: string) => {
    // VoiceOver ignores identical consecutive live-region updates; toggle a trailing NBSP when repeated
    const nextMsg = msg === lastAnnouncementRef.current ? `${msg}\u00A0` : msg;
    lastAnnouncementRef.current = nextMsg;
    setStatusAnnouncement(nextMsg);
  };

  const handleCopy = async (coupon: PublicProductCoupon) => {
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
    }

    let ok = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(coupon.code);
        ok = true;
      } else {
        ok = legacyCopyText(coupon.code);
      }
    } catch {
      ok = legacyCopyText(coupon.code);
    }

    if (ok) {
      setFailedId(null);
      setCopiedId(coupon.id);
      announce(`Copied coupon code ${coupon.code}. Enter your code at checkout.`);
    } else {
      setCopiedId(null);
      setFailedId(coupon.id);
      announce(`Could not copy ${coupon.code}. Please select and copy manually.`);
    }

    resetTimerRef.current = setTimeout(() => {
      setCopiedId(null);
      setFailedId(null);
      setStatusAnnouncement("");
    }, 2200);
  };

  return (
    <section
      aria-labelledby="pdp-available-coupons-heading"
      className="mt-4 rounded-xl border border-neutral-200 bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-3.5 py-2.5 sm:px-4">
        <h2
          id="pdp-available-coupons-heading"
          className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-neutral-900"
        >
          <Tag className="h-3.5 w-3.5 text-neutral-800 shrink-0" aria-hidden="true" />
          <span>Available Coupons</span>
        </h2>
        <p className="text-[11px] font-medium text-neutral-500">Enter your code at checkout.</p>
      </div>

      {/* Live region outside buttons so screen readers reliably announce copy status */}
      <span className="sr-only" role="status" aria-live="polite">
        {statusAnnouncement}
      </span>

      <ul className="divide-y divide-neutral-200">
        {coupons.map((coupon) => {
          const isCopied = copiedId === coupon.id;
          const isFailed = failedId === coupon.id;

          return (
            <li
              key={coupon.id}
              className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-3.5 py-3 sm:px-4"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded border border-dashed border-neutral-400 bg-neutral-50 px-2 py-0.5 font-mono text-xs font-bold tracking-wider text-neutral-900">
                    {coupon.code}
                  </span>
                  <span className="text-xs sm:text-sm font-extrabold text-neutral-900">
                    {coupon.discountLabel}
                  </span>
                </div>
                <p className="text-xs text-neutral-600 leading-snug">{coupon.conditionText}</p>
              </div>

              <button
                type="button"
                onClick={() => handleCopy(coupon)}
                aria-label={isCopied ? `Copied ${coupon.code}` : `Copy code ${coupon.code}`}
                data-copied={isCopied ? "" : undefined}
                data-failed={isFailed ? "" : undefined}
                className={`inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  isCopied
                    ? "border-neutral-900 bg-neutral-900 text-white"
                    : isFailed
                      ? "border-brand-red bg-white text-brand-red"
                      : "border-neutral-300 bg-white text-neutral-900 hover:border-neutral-900 hover:bg-neutral-50 active:bg-neutral-100"
                }`}
              >
                {isCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{isFailed ? "Try again" : "Copy code"}</span>
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
