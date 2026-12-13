import { createLazyFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Activity,
  BarChart3,
  Calendar,
  Compass,
  Database,
  Filter,
  GitBranch,
  History,
  LayoutDashboard,
  Package,
  RefreshCw,
  ShoppingCart,
} from "lucide-react";
import {
  adminGetVisitorOverview,
  type VisitorDateRangeKey,
} from "@/lib/visitor-analytics.functions";
import { OverviewAndChartsPanel } from "@/components/admin/analytics/overview-and-charts";
import {
  AbandonedCartsPanel,
  ConversionFunnelPanel,
  CustomerJourneyTabPanel,
  LiveVisitorsPanel,
  ProductAnalyticsPanel,
  StorageAndSettingsPanel,
  TrafficSourcesPanel,
  VisitorHistoryPanel,
} from "@/components/admin/analytics/analytics-tables-and-storage";
import { CustomerJourneyDrawer } from "@/components/admin/analytics/customer-journey-drawer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createLazyFileRoute("/_authenticated/admin/analytics")({
  component: VisitorAnalyticsDashboardPage,
});

type AnalyticsTabId =
  | "overview"
  | "live"
  | "history"
  | "journey"
  | "products"
  | "sources"
  | "abandoned"
  | "funnel"
  | "storage";

const ANALYTICS_TABS: Array<{
  id: AnalyticsTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "live", label: "Live Visitors", icon: Activity },
  { id: "history", label: "Visitor History", icon: History },
  { id: "journey", label: "Customer Journey", icon: GitBranch },
  { id: "products", label: "Product Analytics", icon: Package },
  { id: "sources", label: "Traffic Sources", icon: Compass },
  { id: "abandoned", label: "Abandoned Carts", icon: ShoppingCart },
  { id: "funnel", label: "Conversion Funnel", icon: Filter },
  { id: "storage", label: "Storage & Settings", icon: Database },
];

const DATE_OPTIONS: Array<{ key: VisitorDateRangeKey; label: string }> = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "last_7_days", label: "Last 7 Days" },
  { key: "last_30_days", label: "Last 30 Days" },
  { key: "last_90_days", label: "Last 90 Days" },
  { key: "custom", label: "Custom Range" },
];

function VisitorAnalyticsDashboardPage() {
  const getOverviewFn = useServerFn(adminGetVisitorOverview);

  const [activeTab, setActiveTab] = useState<AnalyticsTabId>("overview");
  const [dateRange, setDateRange] = useState<VisitorDateRangeKey>("last_7_days");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [drawerSessionId, setDrawerSessionId] = useState<string | null>(null);
  const [tabSelectedSessionId, setTabSelectedSessionId] = useState<string | null>(null);

  const overviewQ = useQuery({
    queryKey: ["admin", "visitor-overview", dateRange, customStart, customEnd],
    queryFn: () =>
      getOverviewFn({
        data: {
          range: dateRange,
          startDate: dateRange === "custom" && customStart ? customStart : undefined,
          endDate: dateRange === "custom" && customEnd ? customEnd : undefined,
        },
      }),
    refetchInterval: activeTab === "overview" ? 60_000 : false,
  });

  const openJourney = (sessionId: string) => {
    setTabSelectedSessionId(sessionId);
    setDrawerSessionId(sessionId);
  };

  return (
    <div className="space-y-6 max-w-[1440px] mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-950 text-white">
              <Activity className="h-4 w-4 text-red-500" />
            </span>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-zinc-950">
              Visitor Analytics
            </h1>
            <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-700">
              First-Party · Consented · Account 2 Worker
            </span>
          </div>
          <p className="text-xs text-zinc-500">
            Real-time shopper journeys, conversion funnels, abandoned bags, and edge storage governance (Asia/Kolkata IST).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/sales-analytics"
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-900 hover:bg-zinc-50 transition-colors"
          >
            <BarChart3 className="h-3.5 w-3.5 text-zinc-700" />
            <span>Sales Reports</span>
          </Link>

          <div className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-1.5">
            <Calendar className="h-3.5 w-3.5 text-zinc-500" />
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as VisitorDateRangeKey)}
              aria-label="Date range filter"
              className="bg-transparent text-xs font-semibold text-zinc-900 outline-none cursor-pointer"
            >
              {DATE_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {dateRange === "custom" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="h-9 w-36 text-xs bg-white border-zinc-300 text-zinc-950"
              />
              <span className="text-xs text-zinc-400">to</span>
              <Input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="h-9 w-36 text-xs bg-white border-zinc-300 text-zinc-950"
              />
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => overviewQ.refetch()}
            disabled={overviewQ.isFetching}
            className="h-9 rounded-xl text-xs gap-1.5 border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${overviewQ.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* 9 Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Visitor Analytics sections"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none"
      >
        {ANALYTICS_TABS.map((tab) => {
          const active = activeTab === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer border ${
                active
                  ? "bg-zinc-950 text-white border-zinc-950 shadow-xs"
                  : "bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100 hover:text-zinc-950"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content Panels */}
      <div>
        {activeTab === "overview" && (
          <OverviewAndChartsPanel
            data={overviewQ.data}
            isLoading={overviewQ.isLoading}
            onOpenSettingsTab={() => setActiveTab("storage")}
          />
        )}

        {activeTab === "live" && (
          <LiveVisitorsPanel
            onSelectSession={openJourney}
            onOpenSettings={() => setActiveTab("storage")}
          />
        )}

        {activeTab === "history" && (
          <VisitorHistoryPanel
            range={dateRange}
            startDate={customStart || undefined}
            endDate={customEnd || undefined}
            onSelectSession={openJourney}
            onOpenSettings={() => setActiveTab("storage")}
          />
        )}

        {activeTab === "journey" && (
          <CustomerJourneyTabPanel
            range={dateRange}
            selectedSessionId={tabSelectedSessionId}
            onSelectSession={setTabSelectedSessionId}
            onOpenDrawer={openJourney}
            onOpenSettings={() => setActiveTab("storage")}
          />
        )}

        {activeTab === "products" && (
          <ProductAnalyticsPanel
            range={dateRange}
            startDate={customStart || undefined}
            endDate={customEnd || undefined}
            onOpenSettings={() => setActiveTab("storage")}
          />
        )}

        {activeTab === "sources" && (
          <TrafficSourcesPanel
            range={dateRange}
            startDate={customStart || undefined}
            endDate={customEnd || undefined}
            onOpenSettings={() => setActiveTab("storage")}
          />
        )}

        {activeTab === "abandoned" && (
          <AbandonedCartsPanel
            range={dateRange}
            startDate={customStart || undefined}
            endDate={customEnd || undefined}
            onSelectSession={openJourney}
            onOpenSettings={() => setActiveTab("storage")}
          />
        )}

        {activeTab === "funnel" && (
          <ConversionFunnelPanel
            range={dateRange}
            startDate={customStart || undefined}
            endDate={customEnd || undefined}
            onOpenSettings={() => setActiveTab("storage")}
          />
        )}

        {activeTab === "storage" && <StorageAndSettingsPanel />}
      </div>

      {/* Customer Journey Slide-Over Panel */}
      <CustomerJourneyDrawer
        sessionId={drawerSessionId}
        onClose={() => setDrawerSessionId(null)}
      />
    </div>
  );
}
