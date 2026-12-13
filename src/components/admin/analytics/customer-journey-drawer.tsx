import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  Heart,
  MapPin,
  Monitor,
  Package,
  Search,
  ShoppingBag,
  Tag,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import { adminGetCustomerJourney } from "@/lib/visitor-analytics.functions";
import {
  formatDuration,
  formatInr,
  formatIstClockOnly,
  formatIstTime,
} from "@/components/admin/analytics/analytics-helpers";
import { Skeleton } from "@/components/ui/skeleton";

function describeEvent(evt: any): { label: string; tone: string; Icon: any } {
  const t = String(evt.eventType || "");
  if (t === "session_started") {
    return { label: `Visited ${evt.pagePath || "Storefront"}`, tone: "bg-zinc-100 text-zinc-700", Icon: Eye };
  }
  if (t === "page_viewed") {
    return {
      label: evt.pagePath === "/" ? "Visited Homepage" : `Viewed ${evt.pagePath}`,
      tone: "bg-zinc-100 text-zinc-700",
      Icon: Eye,
    };
  }
  if (t === "product_viewed") {
    return {
      label: `Viewed ${evt.productTitle || evt.productId || "Product"}`,
      tone: "bg-sky-50 text-sky-700",
      Icon: Package,
    };
  }
  if (t === "category_viewed") {
    return {
      label: `Browsed ${evt.categoryName || "Collection"}`,
      tone: "bg-zinc-100 text-zinc-700",
      Icon: Tag,
    };
  }
  if (t === "product_searched") {
    return {
      label: `Searched catalog (${evt.metadata?.categoryFilter || "all"}, ${evt.metadata?.resultsBucket || "0"} matches)`,
      tone: "bg-zinc-100 text-zinc-700",
      Icon: Search,
    };
  }
  if (t === "size_selected") {
    return {
      label: `Selected Size ${evt.selectedSize || ""}${evt.productTitle ? ` — ${evt.productTitle}` : ""}`,
      tone: "bg-amber-50 text-amber-700",
      Icon: Tag,
    };
  }
  if (t === "color_selected") {
    return {
      label: `Selected Colour ${evt.selectedColor || ""}${evt.productTitle ? ` — ${evt.productTitle}` : ""}`,
      tone: "bg-amber-50 text-amber-700",
      Icon: Tag,
    };
  }
  if (t === "added_to_cart") {
    return {
      label: `Added ${evt.productTitle || "product"} to bag (${formatInr(evt.cartValue || 0)})`,
      tone: "bg-emerald-50 text-emerald-700",
      Icon: ShoppingBag,
    };
  }
  if (t === "removed_from_cart") {
    return {
      label: `Removed ${evt.productTitle || "item"} from bag`,
      tone: "bg-red-50 text-red-600",
      Icon: ShoppingBag,
    };
  }
  if (t === "wishlist_added") {
    return {
      label: `Added ${evt.productTitle || evt.productId || "product"} to wishlist`,
      tone: "bg-rose-50 text-rose-600",
      Icon: Heart,
    };
  }
  if (t === "coupon_copied") {
    return {
      label: `Copied ${evt.couponCode || "coupon"} code`,
      tone: "bg-emerald-50 text-emerald-700",
      Icon: Tag,
    };
  }
  if (t === "coupon_applied") {
    return {
      label: `Applied ${evt.couponCode || "coupon"} coupon`,
      tone: "bg-emerald-50 text-emerald-700",
      Icon: Tag,
    };
  }
  if (t === "checkout_started") {
    return {
      label: `Started checkout (Bag ${formatInr(evt.cartValue || 0)})`,
      tone: "bg-amber-50 text-amber-800",
      Icon: CreditCard,
    };
  }
  if (t === "payment_initiated") {
    return {
      label: `Initiated ${evt.metadata?.paymentMethod || ""} payment`,
      tone: "bg-amber-50 text-amber-800",
      Icon: CreditCard,
    };
  }
  if (t === "purchase_completed") {
    return {
      label: `Purchase completed (${formatInr(evt.purchaseValue || 0)})`,
      tone: "bg-emerald-100 text-emerald-800",
      Icon: CheckCircle2,
    };
  }
  return { label: t.replace(/_/g, " "), tone: "bg-zinc-100 text-zinc-700", Icon: Clock };
}

export function JourneyTimelineContent({ sessionId }: { sessionId: string }) {
  const getJourneyFn = useServerFn(adminGetCustomerJourney);
  const journeyQ = useQuery({
    queryKey: ["admin", "visitor-journey", sessionId],
    queryFn: () => getJourneyFn({ data: { sessionId } }),
    enabled: Boolean(sessionId),
  });

  if (journeyQ.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  const data = journeyQ.data as any;
  if (!data?.available || !data?.session) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-6 text-center text-xs text-zinc-600">
        {data?.errorMessage || "No recorded timeline events were found for this session."}
      </div>
    );
  }

  const s = data.session;
  const timeline = (data.timeline || []) as any[];

  return (
    <div className="space-y-5">
      {/* Header Summary Card */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-zinc-950">{s.displayName}</h3>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  s.isRegistered
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-zinc-100 text-zinc-700"
                }`}
              >
                {s.isRegistered ? <UserCheck className="h-3 w-3" /> : <UserX className="h-3 w-3" />}
                {s.isRegistered ? "Registered" : "Guest"}
              </span>
              {s.isReturning && (
                <span className="rounded-full bg-zinc-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  Returning Visitor
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-zinc-500 flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" /> {s.location}
              </span>
              <span className="inline-flex items-center gap-1">
                <Monitor className="h-3.5 w-3.5" /> {s.deviceType} · {s.browserFamily} ({s.osFamily})
              </span>
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              s.hasPurchased
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : s.checkoutStarted
                  ? "bg-amber-50 text-amber-800 border border-amber-200"
                  : "bg-zinc-100 text-zinc-700"
            }`}
          >
            {s.hasPurchased
              ? `Purchased ${formatInr(s.purchaseValue)}`
              : s.checkoutStarted
                ? "Checkout Started"
                : "Browsing"}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-zinc-100">
          <div className="rounded-xl bg-zinc-50 p-2.5">
            <p className="text-[11px] text-zinc-500">Pages Visited</p>
            <p className="text-sm font-bold text-zinc-950">{s.pageViewsCount}</p>
          </div>
          <div className="rounded-xl bg-zinc-50 p-2.5">
            <p className="text-[11px] text-zinc-500">Products Viewed</p>
            <p className="text-sm font-bold text-zinc-950">{s.productsViewedCount}</p>
          </div>
          <div className="rounded-xl bg-zinc-50 p-2.5">
            <p className="text-[11px] text-zinc-500">Session Duration</p>
            <p className="text-sm font-bold text-zinc-950">{formatDuration(s.durationSeconds)}</p>
          </div>
          <div className="rounded-xl bg-zinc-50 p-2.5">
            <p className="text-[11px] text-zinc-500">Current / Last Bag</p>
            <p className="text-sm font-bold text-zinc-950">{formatInr(s.cartValue)}</p>
          </div>
        </div>

        {Array.isArray(s.couponActivity) && s.couponActivity.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs pt-1">
            <span className="font-semibold text-zinc-600">Coupons:</span>
            {s.couponActivity.map((ca: any, idx: number) => (
              <span
                key={`${ca.code}-${idx}`}
                className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700"
              >
                {ca.code} ({ca.type === "coupon_applied" ? "Applied" : "Copied"})
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Activity Timeline */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
            Recorded Activity Timeline (IST)
          </h4>
          <span className="text-[11px] text-zinc-500">Started {formatIstTime(s.startedAt)}</span>
        </div>

        {timeline.length === 0 ? (
          <p className="py-6 text-center text-xs text-zinc-500">No raw events recorded inside retention window.</p>
        ) : (
          <ol className="mt-4 space-y-3 border-l border-zinc-200 ml-2 pl-4">
            {timeline.map((evt) => {
              const info = describeEvent(evt);
              const Icon = info.Icon;
              return (
                <li key={evt.eventId} className="relative">
                  <span className="absolute -left-[25px] top-1 flex h-4 w-4 items-center justify-center rounded-full bg-white ring-2 ring-zinc-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-zinc-900" />
                  </span>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-100 bg-zinc-50/70 px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${info.tone}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="text-xs font-medium text-zinc-900 break-words">
                        {info.label}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-zinc-500 shrink-0">
                      {formatIstClockOnly(evt.occurredAt)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}

export function CustomerJourneyDrawer({
  sessionId,
  onClose,
}: {
  sessionId: string | null;
  onClose: () => void;
}) {
  if (!sessionId) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Customer journey activity timeline"
    >
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[1px]" onClick={onClose} />
      <aside className="relative z-10 flex h-full w-full max-w-xl flex-col bg-[#f8f9fa] shadow-2xl border-l border-zinc-200">
        <div className="flex items-center justify-between border-b border-zinc-200 bg-white px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-zinc-950">Customer Journey</h2>
            <p className="text-[11px] font-mono text-zinc-500 truncate max-w-[320px]">
              Session {sessionId}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close journey panel"
            className="rounded-xl p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <JourneyTimelineContent sessionId={sessionId} />
        </div>
      </aside>
    </div>
  );
}
