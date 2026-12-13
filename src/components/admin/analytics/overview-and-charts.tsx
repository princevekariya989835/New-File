import {
  Activity,
  Clock,
  Eye,
  IndianRupee,
  Package,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
  UserPlus,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { VisitorOverviewResponse } from "@/lib/visitor-analytics.functions";
import {
  AnalyticsUnavailableCard,
  AnimatedCounter,
  EmptyAnalyticsState,
  formatDuration,
  formatInr,
} from "@/components/admin/analytics/analytics-helpers";
import { Skeleton } from "@/components/ui/skeleton";

const CHART_PALETTE = ["#111827", "#dc2626", "#059669", "#2563eb", "#d97706", "#7c3aed"];

function KpiCard({
  label,
  value,
  subtext,
  icon: Icon,
  accent = "neutral",
  formatter,
}: {
  label: string;
  value: number;
  subtext?: string;
  icon: any;
  accent?: "neutral" | "green" | "red";
  formatter?: (n: number) => string;
}) {
  const tone =
    accent === "green"
      ? "text-emerald-600"
      : accent === "red"
        ? "text-red-600"
        : "text-zinc-950";
  const badgeBg =
    accent === "green"
      ? "bg-emerald-50 text-emerald-600"
      : accent === "red"
        ? "bg-red-50 text-red-600"
        : "bg-zinc-100 text-zinc-700";

  return (
    <div className="rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-xs transition-shadow hover:shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          {label}
        </span>
        <span className={`flex h-7 w-7 items-center justify-center rounded-xl ${badgeBg}`}>
          <Icon className="h-3.5 w-3.5" />
        </span>
      </div>
      <div className={`mt-2 text-2xl font-bold tracking-tight ${tone}`}>
        <AnimatedCounter value={value} formatter={formatter} />
      </div>
      {subtext && <p className="mt-1 text-[11px] text-zinc-500 leading-tight">{subtext}</p>}
    </div>
  );
}

export function OverviewAndChartsPanel({
  data,
  isLoading,
  onOpenSettingsTab,
}: {
  data: VisitorOverviewResponse | undefined;
  isLoading: boolean;
  onOpenSettingsTab: () => void;
}) {
  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl bg-white" />
          ))}
        </div>
        <div className="grid lg:grid-cols-2 gap-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-72 rounded-2xl bg-white" />
          ))}
        </div>
      </div>
    );
  }

  if (!data || !data.available) {
    return (
      <AnalyticsUnavailableCard
        errorCode={data?.errorCode}
        errorMessage={data?.errorMessage}
        onOpenSettingsTab={onOpenSettingsTab}
      />
    );
  }

  const s = data.summary;
  const c = data.charts;

  return (
    <div className="space-y-6">
      {/* Clarity notice separating unique visitors vs sessions vs page views (Asia/Kolkata IST) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-xs text-zinc-600 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Reporting in Asia/Kolkata (IST)
          </span>
          <span>{data.uniqueVisitorsNote}</span>
        </div>
        <span className="text-[11px] text-zinc-500">{data.approximateLiveNote}</span>
      </div>

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
        <KpiCard
          label="Online Now (Approx.)"
          value={s.onlineVisitors}
          subtext="Active in last 5 min"
          icon={Activity}
          accent={s.onlineVisitors > 0 ? "green" : "neutral"}
        />
        <KpiCard
          label="Today's Unique Visitors"
          value={s.todayUniqueVisitors}
          subtext={`Yesterday: ${s.yesterdayUniqueVisitors.toLocaleString("en-IN")}`}
          icon={Users}
          accent={s.todayUniqueVisitors >= s.yesterdayUniqueVisitors ? "green" : "red"}
        />
        <KpiCard
          label="Period Unique Visitors"
          value={s.uniqueVisitors}
          subtext={`New ${s.newVisitors} · Returning ${s.returningVisitors}`}
          icon={UserPlus}
        />
        <KpiCard
          label="Total Sessions"
          value={s.totalSessions}
          subtext={`Avg duration: ${formatDuration(s.avgSessionDurationSec)}`}
          icon={Clock}
        />
        <KpiCard
          label="Page Views"
          value={s.pageViews}
          subtext={`Product views: ${s.productViews.toLocaleString("en-IN")}`}
          icon={Eye}
        />
        <KpiCard
          label="Product Views"
          value={s.productViews}
          subtext="Distinct product impressions"
          icon={Package}
        />
        <KpiCard
          label="Add-to-Cart Rate"
          value={s.addToCartRate}
          subtext="Sessions with bag items"
          icon={ShoppingBag}
          accent="green"
          formatter={(v) => `${v.toFixed(1)}%`}
        />
        <KpiCard
          label="Checkout Rate"
          value={s.checkoutConversionRate}
          subtext="Sessions reaching checkout"
          icon={ShoppingCart}
          formatter={(v) => `${v.toFixed(1)}%`}
        />
        <KpiCard
          label="Purchase Conversion"
          value={s.purchaseConversionRate}
          subtext="Verified order conversion"
          icon={TrendingUp}
          accent="green"
          formatter={(v) => `${v.toFixed(1)}%`}
        />
        <KpiCard
          label="Attributed Revenue"
          value={s.attributedRevenueInr}
          subtext={`Abandoned carts: ${s.abandonedCarts.toLocaleString("en-IN")}`}
          icon={IndianRupee}
          accent="green"
          formatter={(v) => formatInr(v)}
        />
      </div>

      {/* 9 Interactive Charts */}
      <div className="grid lg:grid-cols-2 gap-5">
        {/* 1. Hourly Visitors */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-zinc-950">Hourly Visitors (IST)</h3>
              <p className="text-xs text-zinc-500">Visitors &amp; sessions across 24 IST hours</p>
            </div>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={c.hourlyVisitors}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis dataKey="hour" tick={{ fontSize: 10, fill: "#71717a" }} interval={3} />
                <YAxis tick={{ fontSize: 10, fill: "#71717a" }} allowDecimals={false} />
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: "#e4e4e7", fontSize: 12 }} />
                <Bar dataKey="visitors" name="Visitors" fill="#111827" radius={[4, 4, 0, 0]} />
                <Bar dataKey="sessions" name="Sessions" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 2. Daily Visitors */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-zinc-950">Daily Visitors &amp; Sessions</h3>
            <p className="text-xs text-zinc-500">Daily unique visitors, sessions, and page views</p>
          </div>
          <div className="h-60">
            {c.dailyVisitors.length === 0 ? (
              <EmptyAnalyticsState title="No daily records yet" description="Daily chart populates as consented visitor events arrive." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={c.dailyVisitors}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#71717a" }} />
                  <YAxis tick={{ fontSize: 10, fill: "#71717a" }} allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: 12, borderColor: "#e4e4e7", fontSize: 12 }} />
                  <Area
                    type="monotone"
                    dataKey="uniqueVisitors"
                    name="Unique Visitors"
                    stroke="#059669"
                    fill="#d1fae5"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="sessions"
                    name="Sessions"
                    stroke="#111827"
                    fill="#f4f4f5"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* 3. Weekly Traffic */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-zinc-950">Weekly Traffic</h3>
            <p className="text-xs text-zinc-500">Sessions and page views grouped by week</p>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={c.weeklyTraffic}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis dataKey="week" tick={{ fontSize: 10, fill: "#71717a" }} />
                <YAxis tick={{ fontSize: 10, fill: "#71717a" }} allowDecimals={false} />
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: "#e4e4e7", fontSize: 12 }} />
                <Bar dataKey="sessions" name="Sessions" fill="#111827" radius={[4, 4, 0, 0]} />
                <Bar dataKey="pageViews" name="Page Views" fill="#059669" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 4. Monthly Traffic */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-zinc-950">Monthly Traffic</h3>
            <p className="text-xs text-zinc-500">Aggregated sessions and page views by month</p>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={c.monthlyTraffic}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis dataKey="month" tick={{ fontSize: 10, fill: "#71717a" }} />
                <YAxis tick={{ fontSize: 10, fill: "#71717a" }} allowDecimals={false} />
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: "#e4e4e7", fontSize: 12 }} />
                <Bar dataKey="sessions" name="Sessions" fill="#111827" radius={[4, 4, 0, 0]} />
                <Bar dataKey="pageViews" name="Page Views" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 5. Revenue Trends */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-zinc-950">Attributed Revenue Trends</h3>
            <p className="text-xs text-zinc-500">Verified server-side revenue by IST date</p>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={c.dailyVisitors}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#71717a" }} />
                <YAxis tick={{ fontSize: 10, fill: "#71717a" }} />
                <Tooltip
                  formatter={(v: any) => formatInr(Number(v || 0))}
                  contentStyle={{ borderRadius: 12, borderColor: "#e4e4e7", fontSize: 12 }}
                />
                <Line
                  type="monotone"
                  dataKey="revenue"
                  name="Revenue (INR)"
                  stroke="#059669"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 6. Device Distribution */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-zinc-950">Device Distribution</h3>
            <p className="text-xs text-zinc-500">Mobile vs desktop vs tablet session share</p>
          </div>
          <div className="h-56 flex items-center">
            {c.deviceDistribution.length === 0 ? (
              <p className="w-full text-center text-xs text-zinc-500">No device data in range.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={c.deviceDistribution}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {c.deviceDistribution.map((_, idx) => (
                      <Cell key={idx} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ borderRadius: 12, borderColor: "#e4e4e7", fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* 7. Traffic Sources */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-zinc-950">Traffic Sources</h3>
            <p className="text-xs text-zinc-500">Sessions by referrer / UTM attribution</p>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={c.trafficSources} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis type="number" tick={{ fontSize: 10, fill: "#71717a" }} allowDecimals={false} />
                <YAxis dataKey="source" type="category" width={96} tick={{ fontSize: 10, fill: "#18181b" }} />
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: "#e4e4e7", fontSize: 12 }} />
                <Bar dataKey="sessions" name="Sessions" fill="#111827" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 8. Top Cities */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-zinc-950">Top Cities (Approximate Geo)</h3>
            <p className="text-xs text-zinc-500">Sessions grouped by edge city metadata</p>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={c.topCities} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis type="number" tick={{ fontSize: 10, fill: "#71717a" }} allowDecimals={false} />
                <YAxis dataKey="city" type="category" width={96} tick={{ fontSize: 10, fill: "#18181b" }} />
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: "#e4e4e7", fontSize: 12 }} />
                <Bar dataKey="sessions" name="Sessions" fill="#dc2626" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 9. Most Viewed Products */}
        <div className="lg:col-span-2 rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-zinc-950">Most Viewed Products</h3>
            <p className="text-xs text-zinc-500">Top product views vs add-to-cart and purchases</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={c.mostViewedProducts}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis dataKey="productTitle" tick={{ fontSize: 10, fill: "#18181b" }} />
                <YAxis tick={{ fontSize: 10, fill: "#71717a" }} allowDecimals={false} />
                <Tooltip contentStyle={{ borderRadius: 12, borderColor: "#e4e4e7", fontSize: 12 }} />
                <Bar dataKey="views" name="Views" fill="#111827" radius={[4, 4, 0, 0]} />
                <Bar dataKey="addToCarts" name="Add to Bag" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="purchases" name="Purchased" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
