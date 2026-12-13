import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Eye,
  Play,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { getVisitorTrackerDiagnostics } from "@/lib/visitor-tracker";
import {
  adminDeleteVisitorAnalytics,
  adminGetAbandonedCarts,
  adminGetAnalyticsStorage,
  adminGetConversionFunnel,
  adminGetLiveVisitors,
  adminGetProductAnalytics,
  adminGetTrafficSources,
  adminGetVisitorHistory,
  adminRunAnalyticsMaintenance,
  adminUpdateAnalyticsSettings,
  type VisitorDateRangeKey,
} from "@/lib/visitor-analytics.functions";
import {
  AnalyticsUnavailableCard,
  EmptyAnalyticsState,
  formatBytes,
  formatDuration,
  formatInr,
  formatIstTime,
} from "@/components/admin/analytics/analytics-helpers";
import { JourneyTimelineContent } from "@/components/admin/analytics/customer-journey-drawer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";

/* ======================== 2. LIVE VISITORS ======================== */
export function LiveVisitorsPanel({
  onSelectSession,
  onOpenSettings,
}: {
  onSelectSession: (sessionId: string) => void;
  onOpenSettings: () => void;
}) {
  const getLiveFn = useServerFn(adminGetLiveVisitors);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [page, setPage] = useState(1);

  const q = useQuery({
    queryKey: ["admin", "visitor-live", page],
    queryFn: () => getLiveFn({ data: { page, limit: 25 } }),
    refetchInterval: autoRefresh ? 20_000 : false,
  });

  if (q.isLoading) {
    return <Skeleton className="h-72 w-full rounded-2xl bg-white" />;
  }
  const res = q.data as any;
  if (!res?.available) {
    return <AnalyticsUnavailableCard errorMessage={res?.errorMessage} onOpenSettingsTab={onOpenSettings} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex items-center gap-2 text-xs text-zinc-600">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            {res.total} Online (Approximate · Last {res.windowMinutes}m)
          </span>
          <span>Live stats update conservatively from consented tabs &amp; active interactions.</span>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
            <span>Auto-refresh (20s)</span>
            <Switch checked={autoRefresh} onCheckedChange={setAutoRefresh} />
          </label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => q.refetch()}
            disabled={q.isFetching}
            className="h-8 rounded-xl text-xs gap-1.5 border-zinc-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${q.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {res.items.length === 0 ? (
        <EmptyAnalyticsState
          title="No active visitors right now"
          description="Live visitors appear here whenever consented shoppers have interacted within the last 5 minutes."
        />
      ) : (
        <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="p-3.5">Visitor</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5">Location</th>
                  <th className="p-3.5">Device / Browser</th>
                  <th className="p-3.5">Current Page</th>
                  <th className="p-3.5">Source</th>
                  <th className="p-3.5">Duration</th>
                  <th className="p-3.5">Last Activity</th>
                  <th className="p-3.5 text-right">Bag</th>
                  <th className="p-3.5 text-right">Journey</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {res.items.map((v: any) => (
                  <tr key={v.sessionId} className="hover:bg-zinc-50/70">
                    <td className="p-3.5 font-semibold text-zinc-950">{v.displayName}</td>
                    <td className="p-3.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        <Activity className="h-3 w-3" />
                        {v.onlineStatus}
                      </span>
                    </td>
                    <td className="p-3.5 text-zinc-600">{v.location}</td>
                    <td className="p-3.5 text-zinc-600">
                      {v.deviceType} · {v.browserFamily}
                    </td>
                    <td className="p-3.5 max-w-[190px]">
                      <p className="font-mono text-[11px] text-zinc-900 truncate">{v.currentPath}</p>
                      {v.currentProductTitle && (
                        <p className="text-[11px] text-zinc-500 truncate">{v.currentProductTitle}</p>
                      )}
                    </td>
                    <td className="p-3.5 text-zinc-700">{v.trafficSource}</td>
                    <td className="p-3.5 font-mono text-zinc-700">{formatDuration(v.durationSeconds)}</td>
                    <td className="p-3.5 text-zinc-500">{formatIstTime(v.lastActivityAt)}</td>
                    <td className="p-3.5 text-right font-semibold text-zinc-950">
                      {v.cartValue > 0 ? formatInr(v.cartValue) : "—"}
                    </td>
                    <td className="p-3.5 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onSelectSession(v.sessionId)}
                        className="h-7 rounded-lg text-[11px] gap-1 border-zinc-300"
                      >
                        <Eye className="h-3 w-3" />
                        View
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/* ======================== 3. VISITOR HISTORY ======================== */
export function VisitorHistoryPanel({
  range,
  startDate,
  endDate,
  onSelectSession,
  onOpenSettings,
}: {
  range: VisitorDateRangeKey;
  startDate?: string;
  endDate?: string;
  onSelectSession: (sessionId: string) => void;
  onOpenSettings: () => void;
}) {
  const qc = useQueryClient();
  const getHistoryFn = useServerFn(adminGetVisitorHistory);
  const deleteVisitorFn = useServerFn(adminDeleteVisitorAnalytics);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [device, setDevice] = useState("all");
  const [registered, setRegistered] = useState("all");

  const q = useQuery({
    queryKey: ["admin", "visitor-history", range, startDate, endDate, page, search, device, registered],
    queryFn: () =>
      getHistoryFn({
        data: { range, startDate, endDate, page, limit: 25, q: search, device, registered },
      }),
  });

  const eraseMut = useMutation({
    mutationFn: (vars: { visitorId: string; customerRef?: string | null }) =>
      deleteVisitorFn({ data: vars }),
    onSuccess: () => {
      toast.success("Visitor analytics records erased.");
      qc.invalidateQueries({ queryKey: ["admin", "visitor-history"] });
      qc.invalidateQueries({ queryKey: ["admin", "visitor-overview"] });
      qc.invalidateQueries({ queryKey: ["admin", "visitor-live"] });
    },
    onError: (err: Error) => toast.error(err.message || "Failed to erase visitor analytics"),
  });

  const res = q.data as any;
  if (q.isLoading) return <Skeleton className="h-80 w-full rounded-2xl bg-white" />;
  if (!res?.available) {
    return <AnalyticsUnavailableCard errorMessage={res?.errorMessage} onOpenSettingsTab={onOpenSettings} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Filter by visitor ID, city, source, or path…"
            className="pl-9 h-9 bg-zinc-50 border-zinc-200 text-zinc-950"
          />
        </div>
        <select
          value={device}
          onChange={(e) => {
            setPage(1);
            setDevice(e.target.value);
          }}
          className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900"
        >
          <option value="all">All Devices</option>
          <option value="mobile">Mobile</option>
          <option value="desktop">Desktop</option>
          <option value="tablet">Tablet</option>
        </select>
        <select
          value={registered}
          onChange={(e) => {
            setPage(1);
            setRegistered(e.target.value);
          }}
          className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900"
        >
          <option value="all">Guests &amp; Registered</option>
          <option value="registered">Registered Only</option>
          <option value="guest">Guests Only</option>
        </select>
      </div>

      {res.items.length === 0 ? (
        <EmptyAnalyticsState
          title="No visitor sessions in this filter"
          description="Consented sessions matching your date range and filters will appear here."
        />
      ) : (
        <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="p-3.5">Visitor</th>
                  <th className="p-3.5">Location &amp; Device</th>
                  <th className="p-3.5">Source</th>
                  <th className="p-3.5">Pages / Products</th>
                  <th className="p-3.5">Duration</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5">Started (IST)</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {res.items.map((v: any) => (
                  <tr key={v.sessionId} className="hover:bg-zinc-50/70">
                    <td className="p-3.5">
                      <p className="font-bold text-zinc-950">{v.displayName}</p>
                      <p className="text-[11px] text-zinc-500">
                        {v.isRegistered ? "Registered" : "Guest"}
                        {v.isReturning ? " · Returning" : " · New"}
                      </p>
                    </td>
                    <td className="p-3.5 text-zinc-700">
                      <p>{v.location}</p>
                      <p className="text-[11px] text-zinc-500">
                        {v.deviceType} · {v.browserFamily}
                      </p>
                    </td>
                    <td className="p-3.5 text-zinc-700">{v.trafficSource}</td>
                    <td className="p-3.5 text-zinc-700">
                      {v.pageViewsCount} pages · {v.productViewsCount} products
                    </td>
                    <td className="p-3.5 font-mono text-zinc-700">{formatDuration(v.durationSeconds)}</td>
                    <td className="p-3.5">
                      {v.hasPurchased ? (
                        <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                          Purchased {formatInr(v.purchaseValue)}
                        </span>
                      ) : v.checkoutStarted ? (
                        <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          Checkout ({formatInr(v.cartValue)})
                        </span>
                      ) : v.cartValue > 0 ? (
                        <span className="inline-flex rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-semibold text-zinc-800">
                          Bag {formatInr(v.cartValue)}
                        </span>
                      ) : (
                        <span className="text-zinc-500">Browsed</span>
                      )}
                    </td>
                    <td className="p-3.5 text-zinc-500">{formatIstTime(v.startedAt)}</td>
                    <td className="p-3.5 text-right space-x-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onSelectSession(v.sessionId)}
                        className="h-7 rounded-lg text-[11px] border-zinc-300"
                      >
                        Journey
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={eraseMut.isPending}
                        onClick={() =>
                          eraseMut.mutate({ visitorId: v.visitorId, customerRef: v.customerRef })
                        }
                        title="Delete individual visitor analytics data"
                        className="h-7 w-7 p-0 text-zinc-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {res.total > 25 && (
            <div className="flex items-center justify-between border-t border-zinc-200 px-4 py-3 text-xs">
              <span className="text-zinc-500">
                Page {page} · {res.total} total sessions
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-7 rounded-lg text-xs border-zinc-300"
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page * 25 >= res.total}
                  onClick={() => setPage((p) => p + 1)}
                  className="h-7 rounded-lg text-xs border-zinc-300"
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ======================== 4. CUSTOMER JOURNEY TAB ======================== */
export function CustomerJourneyTabPanel({
  range,
  selectedSessionId,
  onSelectSession,
  onOpenDrawer,
  onOpenSettings,
}: {
  range: VisitorDateRangeKey;
  selectedSessionId: string | null;
  onSelectSession: (sid: string) => void;
  onOpenDrawer: (sid: string) => void;
  onOpenSettings: () => void;
}) {
  const getHistoryFn = useServerFn(adminGetVisitorHistory);
  const q = useQuery({
    queryKey: ["admin", "visitor-history-picker", range],
    queryFn: () => getHistoryFn({ data: { range, page: 1, limit: 20 } }),
  });

  const res = q.data as any;
  if (q.isLoading) return <Skeleton className="h-72 w-full rounded-2xl bg-white" />;
  if (!res?.available) {
    return <AnalyticsUnavailableCard errorMessage={res?.errorMessage} onOpenSettingsTab={onOpenSettings} />;
  }

  const activeSid = selectedSessionId || res.items?.[0]?.sessionId || null;

  return (
    <div className="grid lg:grid-cols-[320px_1fr] gap-5 items-start">
      <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden shadow-xs">
        <div className="border-b border-zinc-100 px-4 py-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
            Recent Sessions
          </h3>
        </div>
        {res.items.length === 0 ? (
          <p className="p-6 text-center text-xs text-zinc-500">No recorded sessions yet.</p>
        ) : (
          <div className="divide-y divide-zinc-100 max-h-[540px] overflow-y-auto">
            {res.items.map((item: any) => (
              <button
                key={item.sessionId}
                type="button"
                onClick={() => onSelectSession(item.sessionId)}
                className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                  activeSid === item.sessionId ? "bg-zinc-950 text-white" : "hover:bg-zinc-50 text-zinc-900"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-xs truncate">{item.displayName}</span>
                  <span className="text-[10px] opacity-75">{formatIstTime(item.lastActivityAt)}</span>
                </div>
                <p className="mt-1 text-[11px] opacity-80 truncate">
                  {item.location} · {item.pageViewsCount} pages · {formatDuration(item.durationSeconds)}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>

      <div>
        {activeSid ? (
          <div className="space-y-3">
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onOpenDrawer(activeSid)}
                className="h-8 rounded-xl text-xs border-zinc-300"
              >
                Open in Side Panel
              </Button>
            </div>
            <JourneyTimelineContent sessionId={activeSid} />
          </div>
        ) : (
          <EmptyAnalyticsState
            title="Select a visitor session"
            description="Choose any visitor session to inspect their chronological action timeline."
          />
        )}
      </div>
    </div>
  );
}

/* ======================== 5. PRODUCT ANALYTICS ======================== */
export function ProductAnalyticsPanel({
  range,
  startDate,
  endDate,
  onOpenSettings,
}: {
  range: VisitorDateRangeKey;
  startDate?: string;
  endDate?: string;
  onOpenSettings: () => void;
}) {
  const getProdFn = useServerFn(adminGetProductAnalytics);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const q = useQuery({
    queryKey: ["admin", "visitor-products", range, startDate, endDate, page, search],
    queryFn: () =>
      getProdFn({ data: { range, startDate, endDate, page, limit: 25, q: search } }),
  });

  if (q.isLoading) return <Skeleton className="h-72 w-full rounded-2xl bg-white" />;
  const res = q.data as any;
  if (!res?.available) {
    return <AnalyticsUnavailableCard errorMessage={res?.errorMessage} onOpenSettingsTab={onOpenSettings} />;
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
        <div className="relative max-w-md">
          <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search products by title or ID…"
            className="pl-9 h-9 bg-zinc-50 border-zinc-200 text-zinc-950"
          />
        </div>
      </div>

      {res.items.length === 0 ? (
        <EmptyAnalyticsState
          title="No product activity recorded"
          description="Product views, size/color picks, add-to-cart, wishlist, and purchase metrics will populate here."
        />
      ) : (
        <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="p-3.5">Product</th>
                  <th className="p-3.5 text-right">Views</th>
                  <th className="p-3.5 text-right">Unique Viewers</th>
                  <th className="p-3.5 text-right">Sizes / Colors</th>
                  <th className="p-3.5 text-right">Added / Removed</th>
                  <th className="p-3.5 text-right">Wishlist</th>
                  <th className="p-3.5 text-right">Purchases</th>
                  <th className="p-3.5 text-right">Conv. Rate</th>
                  <th className="p-3.5 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {res.items.map((p: any) => (
                  <tr key={p.productId} className="hover:bg-zinc-50/70">
                    <td className="p-3.5 font-semibold text-zinc-950 max-w-[240px]">
                      <p className="truncate">{p.productTitle}</p>
                      <p className="text-[10px] font-mono text-zinc-400 truncate">{p.productId}</p>
                    </td>
                    <td className="p-3.5 text-right font-semibold text-zinc-950">{p.views}</td>
                    <td className="p-3.5 text-right text-zinc-700">{p.uniqueViewers}</td>
                    <td className="p-3.5 text-right text-zinc-600">
                      {p.sizeSelections} / {p.colorSelections}
                    </td>
                    <td className="p-3.5 text-right">
                      <span className="text-emerald-600 font-semibold">+{p.addToCarts}</span>
                      {" / "}
                      <span className="text-red-600">-{p.removeFromCarts}</span>
                    </td>
                    <td className="p-3.5 text-right text-zinc-700">{p.wishlistAdds}</td>
                    <td className="p-3.5 text-right font-bold text-zinc-950">{p.purchases}</td>
                    <td className="p-3.5 text-right">
                      <span
                        className={`font-semibold ${
                          p.conversionRate > 0 ? "text-emerald-600" : "text-zinc-500"
                        }`}
                      >
                        {p.conversionRate}%
                      </span>
                    </td>
                    <td className="p-3.5 text-right font-bold text-emerald-700">
                      {formatInr(p.revenueInr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/* ======================== 6. TRAFFIC SOURCES ======================== */
export function TrafficSourcesPanel({
  range,
  startDate,
  endDate,
  onOpenSettings,
}: {
  range: VisitorDateRangeKey;
  startDate?: string;
  endDate?: string;
  onOpenSettings: () => void;
}) {
  const getSrcFn = useServerFn(adminGetTrafficSources);
  const q = useQuery({
    queryKey: ["admin", "visitor-sources", range, startDate, endDate],
    queryFn: () => getSrcFn({ data: { range, startDate, endDate } }),
  });

  if (q.isLoading) return <Skeleton className="h-72 w-full rounded-2xl bg-white" />;
  const res = q.data as any;
  if (!res?.available) {
    return <AnalyticsUnavailableCard errorMessage={res?.errorMessage} onOpenSettingsTab={onOpenSettings} />;
  }

  if (res.items.length === 0) {
    return (
      <EmptyAnalyticsState
        title="No traffic attribution data yet"
        description="Direct, Instagram, search, and UTM campaign metrics will appear here."
      />
    );
  }

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden shadow-xs">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 uppercase tracking-wider font-semibold">
            <tr>
              <th className="p-3.5">Source</th>
              <th className="p-3.5">Medium</th>
              <th className="p-3.5 text-right">Sessions</th>
              <th className="p-3.5 text-right">Checkouts</th>
              <th className="p-3.5 text-right">Purchases</th>
              <th className="p-3.5 text-right">Conv. Rate</th>
              <th className="p-3.5 text-right">Revenue</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {res.items.map((s: any, idx: number) => (
              <tr key={`${s.source}-${s.medium}-${idx}`} className="hover:bg-zinc-50/70">
                <td className="p-3.5 font-bold text-zinc-950">{s.source}</td>
                <td className="p-3.5 text-zinc-500 uppercase">{s.medium}</td>
                <td className="p-3.5 text-right font-semibold text-zinc-950">{s.sessions}</td>
                <td className="p-3.5 text-right text-zinc-700">{s.checkoutStarts}</td>
                <td className="p-3.5 text-right font-bold text-zinc-950">{s.purchases}</td>
                <td className="p-3.5 text-right">
                  <span
                    className={`font-semibold ${
                      s.conversionRate > 0 ? "text-emerald-600" : "text-zinc-500"
                    }`}
                  >
                    {s.conversionRate}%
                  </span>
                </td>
                <td className="p-3.5 text-right font-bold text-emerald-700">
                  {formatInr(s.revenueInr)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ======================== 7. ABANDONED CARTS ======================== */
export function AbandonedCartsPanel({
  range,
  startDate,
  endDate,
  onSelectSession,
  onOpenSettings,
}: {
  range: VisitorDateRangeKey;
  startDate?: string;
  endDate?: string;
  onSelectSession: (sid: string) => void;
  onOpenSettings: () => void;
}) {
  const getAbFn = useServerFn(adminGetAbandonedCarts);
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);

  const q = useQuery({
    queryKey: ["admin", "visitor-abandoned", range, startDate, endDate, statusFilter, page],
    queryFn: () =>
      getAbFn({
        data: { range: range === "today" ? "today" : range, startDate, endDate, page, limit: 25, status: statusFilter },
      }),
  });

  if (q.isLoading) return <Skeleton className="h-72 w-full rounded-2xl bg-white" />;
  const res = q.data as any;
  if (!res?.available) {
    return <AnalyticsUnavailableCard errorMessage={res?.errorMessage} onOpenSettingsTab={onOpenSettings} />;
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase text-zinc-500">Abandoned Carts</p>
          <p className="mt-1.5 text-2xl font-bold text-red-600">{res.summary.abandonedCount}</p>
          <p className="text-[11px] text-zinc-500">Threshold: {res.thresholdMinutes}m inactivity</p>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase text-zinc-500">Abandoned Value</p>
          <p className="mt-1.5 text-2xl font-bold text-zinc-950">
            {formatInr(res.summary.abandonedValueInr)}
          </p>
          <p className="text-[11px] text-zinc-500">Manual review only (no auto-emails)</p>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase text-zinc-500">Recovered Carts</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-600">{res.summary.recoveredCount}</p>
          <p className="text-[11px] text-zinc-500">Completed purchase after cart</p>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase text-zinc-500">Recovered Revenue</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700">
            {formatInr(res.summary.recoveredValueInr)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex items-center gap-2 text-xs text-zinc-600">
          <ShoppingCart className="h-4 w-4 text-zinc-900" />
          <span>Filter status:</span>
          {(["all", "abandoned", "recovered"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setPage(1);
                setStatusFilter(st);
              }}
              className={`rounded-lg px-3 py-1.5 font-semibold capitalize transition-colors cursor-pointer ${
                statusFilter === st
                  ? "bg-zinc-950 text-white"
                  : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {res.items.length === 0 ? (
        <EmptyAnalyticsState
          title="No abandoned or recovered carts in this period"
          description="Open shopping bags inactive past the threshold without checkout completion will appear here."
        />
      ) : (
        <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="p-3.5">Shopper</th>
                  <th className="p-3.5">Items Left in Bag</th>
                  <th className="p-3.5 text-right">Cart Value</th>
                  <th className="p-3.5">Checkout</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5">Last Activity (IST)</th>
                  <th className="p-3.5 text-right">Journey</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {res.items.map((c: any) => (
                  <tr key={c.cartId} className="hover:bg-zinc-50/70">
                    <td className="p-3.5 font-bold text-zinc-950">{c.displayName}</td>
                    <td className="p-3.5 max-w-[280px]">
                      <div className="flex flex-wrap gap-1">
                        {(c.items || []).slice(0, 4).map((it: any, i: number) => (
                          <span
                            key={i}
                            className="rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-800"
                          >
                            {it.title} {it.size ? `(${it.size})` : ""} ×{it.qty}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="p-3.5 text-right font-bold text-zinc-950">
                      {formatInr(c.cartValue)}
                    </td>
                    <td className="p-3.5">
                      {c.checkoutStarted ? (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          Reached Checkout
                        </span>
                      ) : (
                        <span className="text-zinc-500">Bag Only</span>
                      )}
                    </td>
                    <td className="p-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                          c.status === "recovered"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-red-50 text-red-600"
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="p-3.5 text-zinc-500">{formatIstTime(c.lastActivityAt)}</td>
                    <td className="p-3.5 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onSelectSession(c.sessionId)}
                        className="h-7 rounded-lg text-[11px] border-zinc-300"
                      >
                        View
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/* ======================== 8. CONVERSION FUNNEL ======================== */
export function ConversionFunnelPanel({
  range,
  startDate,
  endDate,
  onOpenSettings,
}: {
  range: VisitorDateRangeKey;
  startDate?: string;
  endDate?: string;
  onOpenSettings: () => void;
}) {
  const getFunnelFn = useServerFn(adminGetConversionFunnel);
  const q = useQuery({
    queryKey: ["admin", "visitor-funnel", range, startDate, endDate],
    queryFn: () => getFunnelFn({ data: { range, startDate, endDate } }),
  });

  if (q.isLoading) return <Skeleton className="h-72 w-full rounded-2xl bg-white" />;
  const res = q.data as any;
  if (!res?.available) {
    return <AnalyticsUnavailableCard errorMessage={res?.errorMessage} onOpenSettingsTab={onOpenSettings} />;
  }

  const steps = (res.steps || []) as any[];
  const topCount = Math.max(1, Number(steps[0]?.count || 0));

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-xs space-y-5">
      <div>
        <h3 className="text-base font-bold text-zinc-950">Shopping Conversion Funnel</h3>
        <p className="text-xs text-zinc-500">
          Session progression from initial store visit to verified server-side purchase completion.
        </p>
      </div>

      {topCount === 0 || steps.every((s) => s.count === 0) ? (
        <EmptyAnalyticsState
          title="No funnel progression recorded yet"
          description="Sessions progressing through product view, add to bag, checkout, and payment will populate this funnel."
        />
      ) : (
        <div className="space-y-4">
          {steps.map((step, idx) => {
            const widthPct = Math.max(6, Math.min(100, Math.round((step.count / topCount) * 100)));
            return (
              <div key={step.key} className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-950 text-white text-[11px] font-bold">
                      {idx + 1}
                    </span>
                    <span className="font-bold text-zinc-950">{step.label}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-zinc-950">
                      {Number(step.count || 0).toLocaleString("en-IN")} sessions
                    </span>
                    <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                      {step.rateFromStart}% overall
                    </span>
                    {idx > 0 && (
                      <span className="rounded-md bg-red-50 px-2 py-0.5 font-semibold text-red-600">
                        -{step.dropOffPercent}% drop
                      </span>
                    )}
                  </div>
                </div>
                <div className="h-3.5 w-full overflow-hidden rounded-full bg-zinc-100">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      idx === steps.length - 1
                        ? "bg-emerald-600"
                        : idx >= steps.length - 3
                          ? "bg-red-600"
                          : "bg-zinc-950"
                    }`}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ======================== 9. STORAGE & SETTINGS ======================== */
export function StorageAndSettingsPanel() {
  const qc = useQueryClient();
  const getStorageFn = useServerFn(adminGetAnalyticsStorage);
  const saveSettingsFn = useServerFn(adminUpdateAnalyticsSettings);
  const runMaintFn = useServerFn(adminRunAnalyticsMaintenance);

  const q = useQuery({
    queryKey: ["admin", "visitor-storage"],
    queryFn: () => getStorageFn(),
  });

  const [trackingEnabled, setTrackingEnabled] = useState(true);
  const [retentionDays, setRetentionDays] = useState(7);
  const [abandonedRetentionDays, setAbandonedRetentionDays] = useState(30);
  const [abandonThresholdMinutes, setAbandonThresholdMinutes] = useState(30);
  const [onlineWindowMinutes, setOnlineWindowMinutes] = useState(5);
  const [clientDiag, setClientDiag] = useState(() => getVisitorTrackerDiagnostics());
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    executionCtxAvailable?: boolean;
    verifiedDbWrite?: boolean;
    diagnosticTestId?: string;
    testedAt?: string;
  } | null>(null);

  useEffect(() => {
    setClientDiag(getVisitorTrackerDiagnostics());
  }, [q.dataUpdatedAt]);

  useEffect(() => {
    const s = (q.data as any)?.settings;
    if (!s) return;
    setTrackingEnabled(Boolean(s.trackingEnabled));
    setRetentionDays(Number(s.retentionDays || 7));
    setAbandonedRetentionDays(Number(s.abandonedRetentionDays || 30));
    setAbandonThresholdMinutes(Number(s.abandonThresholdMinutes || 30));
    setOnlineWindowMinutes(Number(s.onlineWindowMinutes || 5));
  }, [q.data]);

  const sendTestMut = useMutation({
    mutationFn: async () => {
      const rand =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID().replace(/-/g, "").slice(0, 14)
          : Date.now().toString(36);
      const token =
        typeof localStorage !== "undefined" ? localStorage.getItem("riotous_session") : null;
      const res = await fetch("/api/analytics/track", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "x-analytics-diagnostic": "1",
          ...(token
            ? {
                Authorization: `Bearer ${token}`,
                "x-riotous-session": token,
              }
            : {}),
        },
        body: JSON.stringify({
          diagnostic: true,
          events: [
            {
              eventId: `diag_evt_${rand}`,
              sessionId: `diag_sess_${rand}`,
              visitorId: `diag_vis_${rand}`,
              eventType: "diagnostic_test",
              pagePath: "/admin/analytics",
            },
          ],
        }),
      });
      const json = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || `Diagnostic endpoint returned HTTP ${res.status}`);
      }
      return json;
    },
    onSuccess: (res: any) => {
      const verifiedWrite = Boolean(res?.analyticsResult?.verifiedDbWrite);
      setTestResult({
        ok: true,
        message: res?.message || "Synthetic test event verified cleanly.",
        executionCtxAvailable: Boolean(res?.executionCtxAvailable),
        verifiedDbWrite: verifiedWrite,
        diagnosticTestId: res?.analyticsResult?.diagnosticTestId,
        testedAt: new Date().toISOString(),
      });
      toast.success(
        verifiedWrite
          ? "Test event ingested & D1 write verified (0 genuine visits added)."
          : "Test event forwarded through Main Worker & Analytics Worker.",
      );
      setClientDiag(getVisitorTrackerDiagnostics());
      qc.invalidateQueries({ queryKey: ["admin", "visitor-storage"] });
    },
    onError: (err: Error) => {
      setTestResult({
        ok: false,
        message: err.message || "Diagnostic test event failed",
        testedAt: new Date().toISOString(),
      });
      toast.error(err.message || "Synthetic test event failed");
      qc.invalidateQueries({ queryKey: ["admin", "visitor-storage"] });
    },
  });

  const saveMut = useMutation({
    mutationFn: () =>
      saveSettingsFn({
        data: {
          trackingEnabled,
          retentionDays,
          abandonedRetentionDays,
          abandonThresholdMinutes,
          onlineWindowMinutes,
        },
      }),
    onSuccess: () => {
      toast.success("Analytics retention & tracking settings updated.");
      qc.invalidateQueries({ queryKey: ["admin", "visitor-storage"] });
      qc.invalidateQueries({ queryKey: ["admin", "visitor-overview"] });
    },
    onError: (err: Error) => toast.error(err.message || "Failed to save settings"),
  });

  const maintMut = useMutation({
    mutationFn: () => runMaintFn(),
    onSuccess: (res: any) => {
      toast.success(
        `Aggregated ${res.aggregatedDays?.length || 0} days & pruned ${res.deletedEvents || 0} expired events.`,
      );
      qc.invalidateQueries({ queryKey: ["admin", "visitor-storage"] });
      qc.invalidateQueries({ queryKey: ["admin", "visitor-overview"] });
    },
    onError: (err: Error) => toast.error(err.message || "Maintenance job failed"),
  });

  if (q.isLoading) return <Skeleton className="h-96 w-full rounded-2xl bg-white" />;
  const data = (q.data as any) || {};
  const mainDiag = data.mainDiagnostics || {};
  const workerDiag = data.diagnostics || {};
  const combinedRejectedReasons: Record<string, number> = {};
  for (const [k, v] of Object.entries(mainDiag.rejectedReasons || {})) {
    combinedRejectedReasons[`main:${k}`] = Number(v || 0);
  }
  for (const [k, v] of Object.entries(workerDiag.rejectedReasons || {})) {
    combinedRejectedReasons[`worker:${k}`] = Number(v || 0);
  }
  const totalRejectedCount =
    Number(mainDiag.rejectedEventsCount || 0) + Number(workerDiag.rejectedEventsCount || 0);
  const lastSanitizedError =
    workerDiag.lastErrorMessage || mainDiag.lastForwardError || data.errorMessage || null;
  const lastReceivedDisplay =
    workerDiag.lastEventReceivedAt || mainDiag.lastEventReceivedAt || null;

  return (
    <div className="space-y-6">
      {/* Infrastructure Health & Env Status */}
      <div className="grid md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase text-zinc-500">Main Website Switch (`ANALYTICS_ENABLED`)</p>
          <p className="mt-1.5 flex items-center gap-2 text-base font-bold text-zinc-950">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                data.envEnabled ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            {data.envEnabled ? "Enabled (true)" : "Disabled by Default (false)"}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            Worker Ingestion Switch: {data.settings?.trackingEnabled === false ? "Paused" : "Active"} · Secrets never sent to client JS.
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase text-zinc-500">Account 2 Worker Health (`/health`)</p>
          <p className="mt-1.5 flex items-center gap-2 text-base font-bold text-zinc-950">
            {data.workerHealth?.ok ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-red-600" />
            )}
            {data.workerHealth?.ok
              ? `Connected · D1 ${data.workerHealth.database}${data.workerHealth.latencyMs !== undefined ? ` (${data.workerHealth.latencyMs}ms)` : ""}`
              : `Unreachable (${data.workerHealth?.database || "offline"})`}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            {data.hmacStatus === "verified"
              ? "HMAC authentication verified."
              : data.hasUrl && data.hasSecret
                ? `HMAC check: ${data.hmacErrorCode || "failed"}`
                : "Set ANALYTICS_API_URL & ANALYTICS_SECRET on both Workers."}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase text-zinc-500">D1 Storage &amp; Utilization</p>
          <p className="mt-1.5 text-base font-bold text-zinc-950">
            {data.measured?.databaseBytes !== null && data.measured?.databaseBytes !== undefined
              ? `${formatBytes(data.measured.databaseBytes)} (Measured)`
              : `${formatBytes(data.estimated?.logicalPayloadBytes)} (Estimated)`}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            Est. {data.estimated?.utilizationPercent ?? 0}% of 500 MB benchmark ·{" "}
            {Number(data.measured?.totalRecords || 0).toLocaleString("en-IN")} total rows
          </p>
        </div>
      </div>

      {/* Production Tracking Diagnostics & Live Pipeline Test */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-zinc-900" />
              <h3 className="text-sm font-bold text-zinc-950">Admin Tracking Pipeline Diagnostics</h3>
            </div>
            <p className="text-xs text-zinc-500 mt-0.5">
              End-to-end verification across storefront tracker, Main Worker (`/api/analytics/track`), `ctx.waitUntil`, HMAC signing, Analytics Worker, and D1 writes.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setClientDiag(getVisitorTrackerDiagnostics());
                q.refetch();
              }}
              className="h-8 rounded-xl text-xs gap-1.5 border-zinc-300"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${q.isFetching ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={sendTestMut.isPending}
              onClick={() => sendTestMut.mutate()}
              className="h-8 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 text-xs gap-1.5"
            >
              <Send className="h-3.5 w-3.5" />
              {sendTestMut.isPending ? "Sending Test Event…" : "Send Test Event"}
            </Button>
          </div>
        </div>

        {testResult && (
          <div
            className={`rounded-xl border p-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
              testResult.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                : "border-red-200 bg-red-50 text-red-950"
            }`}
          >
            <div className="space-y-0.5">
              <p className="font-bold flex items-center gap-1.5">
                {testResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-red-600" />
                )}
                {testResult.ok
                  ? `Test Event Verified${testResult.verifiedDbWrite ? " · D1 Write Confirmed (0 customer visits added)" : ""}`
                  : "Test Event Failed"}
              </p>
              <p className="text-[11px] opacity-90">{testResult.message}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              {testResult.executionCtxAvailable !== undefined && (
                <span className="rounded-lg bg-white/80 px-2 py-0.5 border border-current/15">
                  waitUntil: {testResult.executionCtxAvailable ? "active" : "fallback"}
                </span>
              )}
              {testResult.diagnosticTestId && (
                <span className="rounded-lg bg-white/80 px-2 py-0.5 border border-current/15">
                  {testResult.diagnosticTestId}
                </span>
              )}
            </div>
          </div>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl bg-zinc-50 border border-zinc-200/70 p-3">
            <p className="text-[11px] font-semibold uppercase text-zinc-500">Frontend Tracker</p>
            <p className="mt-1 font-bold text-zinc-950">
              {clientDiag.initialized ? "Initialized" : "Idle"}{" "}
              {clientDiag.staffExcluded ? "(Admin Excluded)" : clientDiag.featureEnabled ? "(Active)" : "(Off)"}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Queue: {clientDiag.queueLength} · Flush: {clientDiag.lastFlushStatus}
            </p>
          </div>

          <div className="rounded-xl bg-zinc-50 border border-zinc-200/70 p-3">
            <p className="text-[11px] font-semibold uppercase text-zinc-500">Current Browser Consent</p>
            <p className="mt-1 font-bold text-zinc-950">
              {clientDiag.consentCookieValue === "all"
                ? "Accepted (all)"
                : clientDiag.consentCookieValue === "essential"
                  ? "Rejected (essential only)"
                  : "Unset (awaiting choice)"}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              IDs: {clientDiag.visitorIdPresent ? "visitor" : "no-vid"} / {clientDiag.sessionIdPresent ? "session" : "no-sid"}
            </p>
          </div>

          <div className="rounded-xl bg-zinc-50 border border-zinc-200/70 p-3">
            <p className="text-[11px] font-semibold uppercase text-zinc-500">Main Worker &amp; `waitUntil`</p>
            <p className="mt-1 font-bold text-zinc-950 flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  mainDiag.executionCtxAvailable ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {mainDiag.executionCtxAvailable ? "ExecutionCtx Ready" : "ExecutionCtx Pending"}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              waitUntil jobs: {Number(mainDiag.waitUntilAttachedCount || 0)} · fallback: {Number(mainDiag.unawaitedFallbackCount || 0)}
            </p>
          </div>

          <div className="rounded-xl bg-zinc-50 border border-zinc-200/70 p-3">
            <p className="text-[11px] font-semibold uppercase text-zinc-500">HMAC &amp; DB Write Status</p>
            <p className="mt-1 font-bold text-zinc-950 flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  data.hmacStatus === "verified" && workerDiag.lastDbWriteOk !== false
                    ? "bg-emerald-500"
                    : "bg-red-500"
                }`}
              />
              HMAC {data.hmacStatus === "verified" ? "Verified" : data.hmacStatus || "Unknown"} · DB{" "}
              {workerDiag.lastDbWriteOk === false ? "Write Error" : "Healthy"}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {workerDiag.lastTestVerifiedAt
                ? `Last test: ${formatIstTime(workerDiag.lastTestVerifiedAt)}`
                : "No synthetic test recorded yet"}
            </p>
          </div>

          <div className="rounded-xl bg-zinc-50 border border-zinc-200/70 p-3">
            <p className="text-[11px] font-semibold uppercase text-zinc-500">Last Event Received</p>
            <p className="mt-1 font-bold text-zinc-950">
              {lastReceivedDisplay ? formatIstTime(lastReceivedDisplay) : "Never"}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Type: {workerDiag.lastEventType || mainDiag.lastEventType || "—"}
            </p>
          </div>

          <div className="rounded-xl bg-zinc-50 border border-zinc-200/70 p-3">
            <p className="text-[11px] font-semibold uppercase text-zinc-500">Last Successful DB Insert</p>
            <p className="mt-1 font-bold text-zinc-950">
              {workerDiag.lastDbInsertAt ? formatIstTime(workerDiag.lastDbInsertAt) : "Never"}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Account 2 `visitor_sessions` / `visitor_events`
            </p>
          </div>

          <div className="rounded-xl bg-zinc-50 border border-zinc-200/70 p-3">
            <p className="text-[11px] font-semibold uppercase text-zinc-500">Last Sanitized Error</p>
            <p
              className={`mt-1 font-bold truncate ${
                lastSanitizedError ? "text-red-600" : "text-emerald-700"
              }`}
              title={lastSanitizedError || "No errors"}
            >
              {lastSanitizedError || "None (Healthy)"}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {workerDiag.lastErrorCode || mainDiag.lastForwardErrorCode || "Zero failures logged"}
            </p>
          </div>

          <div className="rounded-xl bg-zinc-50 border border-zinc-200/70 p-3">
            <p className="text-[11px] font-semibold uppercase text-zinc-500">Rejected Events</p>
            <p className="mt-1 font-bold text-zinc-950">
              {totalRejectedCount.toLocaleString("en-IN")} rejected
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Consent/bot/admin/auth exclusions
            </p>
          </div>
        </div>

        {Object.keys(combinedRejectedReasons).length > 0 && (
          <div className="rounded-xl bg-zinc-50 border border-zinc-200/70 p-3">
            <p className="text-[11px] font-semibold uppercase text-zinc-500 mb-2">
              Rejected Event Reasons Breakdown
            </p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(combinedRejectedReasons).map(([reason, count]) => (
                <span
                  key={reason}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-800"
                >
                  <span className="font-mono text-zinc-600">{reason}</span>
                  <span className="font-bold text-zinc-950">{count}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {!data.available && (
        <AnalyticsUnavailableCard errorMessage={data.errorMessage || "Storage metrics require active Account 2 HMAC connectivity."} />
      )}

      {Array.isArray(data.warnings) && data.warnings.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 space-y-1">
          <p className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4" /> Storage Warnings
          </p>
          {data.warnings.map((w: string, i: number) => (
            <p key={i}>• {w}</p>
          ))}
        </div>
      )}

      {data.available && (
        <div className="grid lg:grid-cols-2 gap-6 items-start">
          {/* Measured Table Counts + Cron Status + Estimated Reads/Writes */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-zinc-900" />
                <h3 className="text-sm font-bold text-zinc-950">Measured vs Estimated Storage</h3>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={maintMut.isPending}
                onClick={() => maintMut.mutate()}
                className="h-8 rounded-xl text-xs gap-1.5 border-zinc-300"
              >
                <Play className="h-3.5 w-3.5" />
                {maintMut.isPending ? "Running…" : "Aggregate & Clean Now"}
              </Button>
            </div>

            <div className="space-y-2 text-xs">
              {Object.entries(data.measured?.tableCounts || {}).map(([tbl, count]) => (
                <div
                  key={tbl}
                  className="flex items-center justify-between rounded-xl bg-zinc-50 px-3 py-2"
                >
                  <span className="font-mono text-zinc-700">{tbl}</span>
                  <span className="font-bold text-zinc-950">
                    {Number(count || 0).toLocaleString("en-IN")} rows
                  </span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-zinc-100 text-xs">
              <div className="rounded-xl bg-zinc-50 p-3">
                <p className="text-[11px] text-zinc-500">Last Aggregation (Measured)</p>
                <p className="mt-1 font-semibold text-zinc-950">
                  {formatIstTime(data.measured?.lastAggregationAt)}
                </p>
              </div>
              <div className="rounded-xl bg-zinc-50 p-3">
                <p className="text-[11px] text-zinc-500">Last Cleanup (Measured)</p>
                <p className="mt-1 font-semibold text-zinc-950">
                  {formatIstTime(data.measured?.lastCleanupAt)}
                </p>
              </div>
              <div className="rounded-xl bg-zinc-50 p-3">
                <p className="text-[11px] text-zinc-500">D1 Reads (Estimated)</p>
                <p className="mt-1 font-semibold text-zinc-950">
                  ~{Number(data.estimated?.readsTotal || 0).toLocaleString("en-IN")}
                </p>
              </div>
              <div className="rounded-xl bg-zinc-50 p-3">
                <p className="text-[11px] text-zinc-500">D1 Writes (Estimated)</p>
                <p className="mt-1 font-semibold text-zinc-950">
                  ~{Number(data.estimated?.writesTotal || 0).toLocaleString("en-IN")}
                </p>
              </div>
            </div>
            <p className="text-[11px] text-zinc-500">{data.estimated?.note}</p>
          </div>

          {/* Retention & Threshold Controls */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-zinc-950">Retention &amp; Operational Controls</h3>

            <label className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-zinc-950">Analytics Ingestion Active</p>
                <p className="text-[11px] text-zinc-500">
                  Worker-level emergency pause without modifying Account 1 code.
                </p>
              </div>
              <Switch checked={trackingEnabled} onCheckedChange={setTrackingEnabled} />
            </label>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs text-zinc-700">Raw Events &amp; Sessions Retention (Days)</Label>
                <Input
                  type="number"
                  min={1}
                  max={90}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value || 7))}
                  className="bg-zinc-50 border-zinc-200 text-zinc-950"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-zinc-700">Abandoned Cart Retention (Days)</Label>
                <Input
                  type="number"
                  min={7}
                  max={180}
                  value={abandonedRetentionDays}
                  onChange={(e) => setAbandonedRetentionDays(Number(e.target.value || 30))}
                  className="bg-zinc-50 border-zinc-200 text-zinc-950"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-zinc-700">Cart Abandon Threshold (Minutes)</Label>
                <Input
                  type="number"
                  min={5}
                  max={240}
                  value={abandonThresholdMinutes}
                  onChange={(e) => setAbandonThresholdMinutes(Number(e.target.value || 30))}
                  className="bg-zinc-50 border-zinc-200 text-zinc-950"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-zinc-700">Live Visitor Window (Minutes)</Label>
                <Input
                  type="number"
                  min={1}
                  max={30}
                  value={onlineWindowMinutes}
                  onChange={(e) => setOnlineWindowMinutes(Number(e.target.value || 5))}
                  className="bg-zinc-50 border-zinc-200 text-zinc-950"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                type="button"
                disabled={saveMut.isPending}
                onClick={() => saveMut.mutate()}
                className="rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 gap-1.5 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                {saveMut.isPending ? "Saving…" : "Save Retention Settings"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
