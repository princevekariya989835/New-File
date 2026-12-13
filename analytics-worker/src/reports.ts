import {
  bumpEstimatedOps,
  formatGuestLabel,
  getDiagnosticsState,
  getSystemState,
  istDateShift,
  istDayRangeToUtcIso,
  resolveDateFilterRange,
  safeJsonParse,
  toIstDateString,
  toIstHour,
  type AnalyticsEnv,
} from "./database";
import { aggregateSingleIstDay, markStaleCartsAbandoned, runDailyAggregationAndCleanup } from "./cleanup";

// Short-lived in-memory micro-cache inside the Worker isolate to save D1 read units
const _reportCache = new Map<string, { expiresAt: number; payload: unknown }>();
const REPORT_CACHE_TTL_MS = 12_000;

function getCachedReport<T>(key: string): T | null {
  const entry = _reportCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    _reportCache.delete(key);
    return null;
  }
  return entry.payload as T;
}

function setCachedReport(key: string, payload: unknown): void {
  if (_reportCache.size > 40) {
    const firstKey = _reportCache.keys().next().value;
    if (firstKey) _reportCache.delete(firstKey);
  }
  _reportCache.set(key, { expiresAt: Date.now() + REPORT_CACHE_TTL_MS, payload });
}

export function clearReportCache(): void {
  _reportCache.clear();
}

export async function getOverviewReport(
  url: URL,
  env: AnalyticsEnv,
): Promise<Record<string, unknown>> {
  const rangeParam = url.searchParams.get("range") || "last_7_days";
  const startParam = url.searchParams.get("startDate");
  const endParam = url.searchParams.get("endDate");
  const cacheKey = `overview:${rangeParam}:${startParam || ""}:${endParam || ""}`;
  const cached = getCachedReport<Record<string, unknown>>(cacheKey);
  if (cached) return cached;

  const state = await getSystemState(env.ANALYTICS_DB, env);
  const resolved = resolveDateFilterRange({
    range: rangeParam,
    startDate: startParam,
    endDate: endParam,
  });

  // Ensure today's & yesterday's daily rollups reflect current truth before querying range summaries
  const todayIst = toIstDateString(new Date());
  const yesterdayIst = istDateShift(todayIst, -1);
  await aggregateSingleIstDay(env.ANALYTICS_DB, todayIst);
  await aggregateSingleIstDay(env.ANALYTICS_DB, yesterdayIst);

  const onlineMinutes = Math.max(1, Number(state.online_window_minutes || 5));
  const onlineCutoffIso = new Date(Date.now() - onlineMinutes * 60_000).toISOString();
  const onlineRow = await env.ANALYTICS_DB.prepare(
    `SELECT COUNT(DISTINCT visitor_id) AS online_visitors, COUNT(*) AS active_sessions
     FROM visitor_sessions
     WHERE last_activity_at >= ? AND ended_at IS NULL`,
  )
    .bind(onlineCutoffIso)
    .first<{ online_visitors: number; active_sessions: number }>();

  // Today vs Yesterday unique visitors from exact IST daily snapshots
  const todaySummary = await env.ANALYTICS_DB.prepare(
    "SELECT unique_visitors FROM daily_analytics WHERE date_ist = ? LIMIT 1",
  )
    .bind(todayIst)
    .first<{ unique_visitors: number }>();
  const yesterdaySummary = await env.ANALYTICS_DB.prepare(
    "SELECT unique_visitors FROM daily_analytics WHERE date_ist = ? LIMIT 1",
  )
    .bind(yesterdayIst)
    .first<{ unique_visitors: number }>();

  // Aggregate range metrics from daily_analytics
  const dailyRows = (
    await env.ANALYTICS_DB.prepare(
      `SELECT * FROM daily_analytics
       WHERE date_ist >= ? AND date_ist <= ?
       ORDER BY date_ist ASC`,
    )
      .bind(resolved.startDateIst, resolved.endDateIst)
      .all<Record<string, any>>()
  ).results;

  // Compute TRUE period distinct visitors when window overlaps raw visitor_sessions retention
  const retentionCutoffIst = istDateShift(todayIst, -(Math.max(1, state.retention_days) - 1));
  const rawPeriodRow = await env.ANALYTICS_DB.prepare(
    `SELECT COUNT(DISTINCT visitor_id) AS distinct_visitors,
            COUNT(DISTINCT CASE WHEN is_returning = 0 THEN visitor_id END) AS distinct_new,
            COUNT(DISTINCT CASE WHEN is_returning = 1 THEN visitor_id END) AS distinct_returning
     FROM visitor_sessions
     WHERE started_at >= ? AND started_at <= ?`,
  )
    .bind(resolved.startUtcIso, resolved.endUtcIso)
    .first<{ distinct_visitors: number; distinct_new: number; distinct_returning: number }>();

  const coversOlderThanRetention = resolved.startDateIst < retentionCutoffIst;
  const maxDailyUniques = dailyRows.reduce(
    (mx, r) => Math.max(mx, Number(r.unique_visitors || 0)),
    0,
  );
  const rawDistinct = Number(rawPeriodRow?.distinct_visitors || 0);
  // NEVER sum daily uniques to fabricate a multi-day unique visitor count.
  const uniqueVisitors = coversOlderThanRetention
    ? Math.max(rawDistinct, maxDailyUniques)
    : rawDistinct;
  const uniqueVisitorsIsPartialWindow = coversOlderThanRetention && dailyRows.length > 0;

  let totalSessions = 0;
  let weightedDurationSum = 0;
  let pageViews = 0;
  let productViews = 0;
  let cartSessions = 0;
  let checkoutSessions = 0;
  let purchaseCount = 0;
  let attributedRevenue = 0;
  let abandonedCarts = 0;

  const devicesAgg: Record<string, number> = {};
  const citiesAgg: Record<string, number> = {};
  const sourcesAgg: Record<string, number> = {};

  for (const row of dailyRows || []) {
    const sess = Number(row.total_sessions || 0);
    totalSessions += sess;
    weightedDurationSum += sess * Number(row.avg_session_duration_sec || 0);
    pageViews += Number(row.page_views || 0);
    productViews += Number(row.product_views || 0);
    cartSessions += Number(row.cart_sessions || 0);
    checkoutSessions += Number(row.checkout_started_sessions || 0);
    purchaseCount += Number(row.purchases_count || 0);
    attributedRevenue += Number(row.revenue_inr || 0);
    abandonedCarts += Number(row.abandoned_carts_count || 0);

    for (const [k, v] of Object.entries(safeJsonParse<Record<string, number>>(row.device_breakdown_json, {}))) {
      devicesAgg[k] = (devicesAgg[k] || 0) + Number(v || 0);
    }
    for (const [k, v] of Object.entries(safeJsonParse<Record<string, number>>(row.city_breakdown_json, {}))) {
      citiesAgg[k] = (citiesAgg[k] || 0) + Number(v || 0);
    }
    for (const [k, v] of Object.entries(safeJsonParse<Record<string, number>>(row.source_breakdown_json, {}))) {
      sourcesAgg[k] = (sourcesAgg[k] || 0) + Number(v || 0);
    }
  }

  // Also include live abandoned/active-stale carts within selected period
  await markStaleCartsAbandoned(env, state.abandon_threshold_minutes);
  const abandonedRangeRow = await env.ANALYTICS_DB.prepare(
    `SELECT COUNT(*) AS cnt FROM abandoned_cart_analytics
     WHERE status = 'abandoned' AND last_activity_at >= ? AND last_activity_at <= ?`,
  )
    .bind(resolved.startUtcIso, resolved.endUtcIso)
    .first<{ cnt: number }>();
  abandonedCarts = Math.max(abandonedCarts, Number(abandonedRangeRow?.cnt || 0));

  const avgSessionDurationSec = totalSessions > 0 ? Math.round(weightedDurationSum / totalSessions) : 0;
  const addToCartRate =
    totalSessions > 0 ? Math.round((cartSessions / totalSessions) * 1000) / 10 : 0;
  const checkoutConversionRate =
    totalSessions > 0 ? Math.round((checkoutSessions / totalSessions) * 1000) / 10 : 0;
  const purchaseConversionRate =
    totalSessions > 0 ? Math.round((purchaseCount / totalSessions) * 1000) / 10 : 0;

  // Hourly breakdown in Asia/Kolkata IST for the endDateIst (or range sessions inside retention)
  const { startUtcIso: hourStartUtc, endUtcIso: hourEndUtc } = istDayRangeToUtcIso(
    resolved.rangeKey === "yesterday" ? resolved.startDateIst : todayIst,
    resolved.rangeKey === "yesterday" ? resolved.endDateIst : todayIst,
  );
  const hourlyRaw = (
    await env.ANALYTICS_DB.prepare(
      "SELECT visitor_id, started_at FROM visitor_sessions WHERE started_at >= ? AND started_at <= ?",
    )
      .bind(hourStartUtc, hourEndUtc)
      .all<{ visitor_id: string; started_at: string }>()
  ).results;

  const hourBuckets = Array.from({ length: 24 }, (_, h) => ({
    hour: `${String(h).padStart(2, "0")}:00`,
    visitors: new Set<string>(),
    sessions: 0,
  }));
  for (const s of hourlyRaw || []) {
    const h = toIstHour(s.started_at);
    if (h >= 0 && h < 24) {
      hourBuckets[h].sessions += 1;
      hourBuckets[h].visitors.add(s.visitor_id);
    }
  }
  const hourlyVisitors = hourBuckets.map((b) => ({
    hour: b.hour,
    visitors: b.visitors.size,
    sessions: b.sessions,
  }));

  // Weekly & Monthly rollups directly from daily_analytics
  const weeklyMap = new Map<string, { sessions: number; pageViews: number; revenue: number }>();
  const monthlyMap = new Map<string, { sessions: number; pageViews: number; revenue: number }>();
  for (const row of dailyRows || []) {
    const dt = new Date(`${row.date_ist}T00:00:00Z`);
    const dayOfWeek = (dt.getUTCDay() + 6) % 7;
    const monday = new Date(dt.getTime() - dayOfWeek * 86_400_000).toISOString().slice(0, 10);
    const curW = weeklyMap.get(monday) || { sessions: 0, pageViews: 0, revenue: 0 };
    curW.sessions += Number(row.total_sessions || 0);
    curW.pageViews += Number(row.page_views || 0);
    curW.revenue += Number(row.revenue_inr || 0);
    weeklyMap.set(monday, curW);

    const monthKey = String(row.date_ist).slice(0, 7);
    const curM = monthlyMap.get(monthKey) || { sessions: 0, pageViews: 0, revenue: 0 };
    curM.sessions += Number(row.total_sessions || 0);
    curM.pageViews += Number(row.page_views || 0);
    curM.revenue += Number(row.revenue_inr || 0);
    monthlyMap.set(monthKey, curM);
  }

  // Top viewed products in range
  const topProducts = (
    await env.ANALYTICS_DB.prepare(
      `SELECT product_id, MAX(product_title) AS product_title,
              SUM(views) AS views, SUM(add_to_carts) AS add_to_carts,
              SUM(purchases) AS purchases, SUM(revenue_inr) AS revenue_inr
       FROM product_analytics
       WHERE date_ist >= ? AND date_ist <= ?
       GROUP BY product_id
       ORDER BY views DESC, purchases DESC
       LIMIT 10`,
    )
      .bind(resolved.startDateIst, resolved.endDateIst)
      .all<Record<string, any>>()
  ).results;

  // Traffic source summary in range
  const sourceStats = (
    await env.ANALYTICS_DB.prepare(
      `SELECT source, SUM(sessions) AS sessions, SUM(checkout_starts) AS checkout_starts,
              SUM(purchases) AS purchases, SUM(revenue_inr) AS revenue_inr
       FROM traffic_sources
       WHERE date_ist >= ? AND date_ist <= ?
       GROUP BY source
       ORDER BY sessions DESC
       LIMIT 10`,
    )
      .bind(resolved.startDateIst, resolved.endDateIst)
      .all<Record<string, any>>()
  ).results;

  await bumpEstimatedOps(env.ANALYTICS_DB, 12, 0);

  const payload = {
    timezone: "Asia/Kolkata",
    trackingEnabled: Boolean(state.tracking_enabled),
    range: resolved,
    approximateLiveNote: `Live visitor window: last ${onlineMinutes} minutes (approximate active tabs).`,
    uniqueVisitorsNote: uniqueVisitorsIsPartialWindow
      ? `Exact distinct count covers ${state.retention_days}-day raw retention (${retentionCutoffIst} to ${resolved.endDateIst}). Daily totals are not summed into monthly unique counts.`
      : "Exact distinct visitor count across the selected window.",
    summary: {
      onlineVisitors: Number(onlineRow?.online_visitors || 0),
      todayUniqueVisitors: Number(todaySummary?.unique_visitors || 0),
      yesterdayUniqueVisitors: Number(yesterdaySummary?.unique_visitors || 0),
      uniqueVisitors,
      uniqueVisitorsPartial: uniqueVisitorsIsPartialWindow,
      totalSessions,
      newVisitors: Number(rawPeriodRow?.distinct_new || 0),
      returningVisitors: Number(rawPeriodRow?.distinct_returning || 0),
      pageViews,
      productViews,
      avgSessionDurationSec,
      addToCartRate,
      checkoutConversionRate,
      purchaseConversionRate,
      attributedRevenueInr: Math.round(attributedRevenue * 100) / 100,
      abandonedCarts,
    },
    charts: {
      hourlyVisitors,
      dailyVisitors: (dailyRows || []).map((r) => ({
        date: r.date_ist,
        uniqueVisitors: Number(r.unique_visitors || 0),
        sessions: Number(r.total_sessions || 0),
        pageViews: Number(r.page_views || 0),
        revenue: Math.round(Number(r.revenue_inr || 0) * 100) / 100,
        purchases: Number(r.purchases_count || 0),
      })),
      weeklyTraffic: Array.from(weeklyMap.entries()).map(([weekStart, v]) => ({
        week: weekStart,
        sessions: v.sessions,
        pageViews: v.pageViews,
        revenue: Math.round(v.revenue * 100) / 100,
      })),
      monthlyTraffic: Array.from(monthlyMap.entries()).map(([month, v]) => ({
        month,
        sessions: v.sessions,
        pageViews: v.pageViews,
        revenue: Math.round(v.revenue * 100) / 100,
      })),
      deviceDistribution: Object.entries(devicesAgg).map(([name, value]) => ({ name, value })),
      topCities: Object.entries(citiesAgg)
        .map(([city, sessions]) => ({ city, sessions }))
        .sort((a, b) => b.sessions - a.sessions)
        .slice(0, 8),
      trafficSources:
        (sourceStats || []).length > 0
          ? (sourceStats || []).map((s) => ({
              source: s.source,
              sessions: Number(s.sessions || 0),
              purchases: Number(s.purchases || 0),
              revenue: Math.round(Number(s.revenue_inr || 0) * 100) / 100,
            }))
          : Object.entries(sourcesAgg).map(([source, sessions]) => ({
              source,
              sessions,
              purchases: 0,
              revenue: 0,
            })),
      mostViewedProducts: (topProducts || []).map((p) => ({
        productId: p.product_id,
        productTitle: p.product_title || p.product_id,
        views: Number(p.views || 0),
        addToCarts: Number(p.add_to_carts || 0),
        purchases: Number(p.purchases || 0),
        revenue: Math.round(Number(p.revenue_inr || 0) * 100) / 100,
      })),
    },
  };

  setCachedReport(cacheKey, payload);
  return payload;
}

export async function getLiveVisitorsReport(url: URL, env: AnalyticsEnv) {
  const state = await getSystemState(env.ANALYTICS_DB, env);
  const onlineMinutes = Math.max(1, Number(state.online_window_minutes || 5));
  const cutoffIso = new Date(Date.now() - onlineMinutes * 60_000).toISOString();
  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 25)));
  const offset = (page - 1) * limit;

  const totalRow = await env.ANALYTICS_DB.prepare(
    "SELECT COUNT(*) AS cnt FROM visitor_sessions WHERE last_activity_at >= ? AND ended_at IS NULL",
  )
    .bind(cutoffIso)
    .first<{ cnt: number }>();

  const rows = (
    await env.ANALYTICS_DB.prepare(
      `SELECT * FROM visitor_sessions
       WHERE last_activity_at >= ? AND ended_at IS NULL
       ORDER BY last_activity_at DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(cutoffIso, limit, offset)
      .all<Record<string, any>>()
  ).results;

  await bumpEstimatedOps(env.ANALYTICS_DB, 2, 0);

  return {
    approximate: true,
    windowMinutes: onlineMinutes,
    total: Number(totalRow?.cnt || 0),
    page,
    limit,
    items: (rows || []).map((r) => ({
      sessionId: r.session_id,
      visitorId: r.visitor_id,
      guestLabel: formatGuestLabel(r.visitor_id),
      customerRef: r.customer_ref || null,
      isRegistered: Boolean(r.is_registered),
      isReturning: Boolean(r.is_returning),
      onlineStatus: "Online (approx.)",
      location:
        [r.city !== "Unknown" ? r.city : "", r.region, r.country !== "Unknown" ? r.country : ""]
          .filter(Boolean)
          .join(", ") || "India / Approximate",
      deviceType: r.device_type,
      browserFamily: r.browser_family,
      osFamily: r.os_family,
      currentPath: r.current_path,
      currentProductId: r.current_product_id,
      currentProductTitle: r.current_product_title,
      trafficSource: r.traffic_source,
      startedAt: r.started_at,
      lastActivityAt: r.last_activity_at,
      durationSeconds: Number(r.duration_seconds || 0),
      cartValue: Number(r.cart_value || 0),
      cartItemsCount: Number(r.cart_items_count || 0),
      currency: r.currency || "INR",
    })),
  };
}

export async function getVisitorHistoryReport(url: URL, env: AnalyticsEnv) {
  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 25)));
  const offset = (page - 1) * limit;
  const search = String(url.searchParams.get("q") || "").trim();
  const device = String(url.searchParams.get("device") || "all").toLowerCase().trim();
  const reg = String(url.searchParams.get("registered") || "all").toLowerCase().trim();
  const resolved = resolveDateFilterRange({
    range: url.searchParams.get("range") || "last_7_days",
    startDate: url.searchParams.get("startDate"),
    endDate: url.searchParams.get("endDate"),
  });

  const whereParts: string[] = ["started_at >= ? AND started_at <= ?"];
  const bindings: unknown[] = [resolved.startUtcIso, resolved.endUtcIso];

  if (device !== "all" && ["mobile", "tablet", "desktop"].includes(device)) {
    whereParts.push("device_type = ?");
    bindings.push(device);
  }
  if (reg === "registered") {
    whereParts.push("is_registered = 1");
  } else if (reg === "guest") {
    whereParts.push("is_registered = 0");
  }
  if (search) {
    const like = `%${search}%`;
    whereParts.push("(visitor_id LIKE ? OR customer_ref LIKE ? OR city LIKE ? OR traffic_source LIKE ? OR entry_path LIKE ?)");
    bindings.push(like, like, like, like, like);
  }

  const whereClause = whereParts.join(" AND ");
  const totalRow = await env.ANALYTICS_DB.prepare(
    `SELECT COUNT(*) AS cnt FROM visitor_sessions WHERE ${whereClause}`,
  )
    .bind(...bindings)
    .first<{ cnt: number }>();

  const rows = (
    await env.ANALYTICS_DB.prepare(
      `SELECT * FROM visitor_sessions
       WHERE ${whereClause}
       ORDER BY last_activity_at DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(...bindings, limit, offset)
      .all<Record<string, any>>()
  ).results;

  await bumpEstimatedOps(env.ANALYTICS_DB, 2, 0);

  return {
    total: Number(totalRow?.cnt || 0),
    page,
    limit,
    items: (rows || []).map((r) => ({
      sessionId: r.session_id,
      visitorId: r.visitor_id,
      guestLabel: formatGuestLabel(r.visitor_id),
      customerRef: r.customer_ref || null,
      isRegistered: Boolean(r.is_registered),
      isReturning: Boolean(r.is_returning),
      location:
        [r.city !== "Unknown" ? r.city : "", r.region, r.country !== "Unknown" ? r.country : ""]
          .filter(Boolean)
          .join(", ") || "Unknown",
      deviceType: r.device_type,
      browserFamily: r.browser_family,
      entryPath: r.entry_path,
      currentPath: r.current_path,
      trafficSource: r.traffic_source,
      startedAt: r.started_at,
      lastActivityAt: r.last_activity_at,
      durationSeconds: Number(r.duration_seconds || 0),
      pageViewsCount: Number(r.page_views_count || 0),
      productViewsCount: Number(r.product_views_count || 0),
      cartValue: Number(r.cart_value || 0),
      checkoutStarted: Boolean(r.checkout_started),
      hasPurchased: Boolean(r.has_purchased),
      purchaseValue: Number(r.purchase_value || 0),
      currency: r.currency || "INR",
    })),
  };
}

export async function getCustomerJourneyReport(sessionId: string, env: AnalyticsEnv) {
  const session = await env.ANALYTICS_DB.prepare(
    "SELECT * FROM visitor_sessions WHERE session_id = ? LIMIT 1",
  )
    .bind(sessionId)
    .first<Record<string, any>>();

  if (!session) {
    return null;
  }

  const events = (
    await env.ANALYTICS_DB.prepare(
      `SELECT * FROM visitor_events
       WHERE session_id = ?
       ORDER BY occurred_at ASC, created_at ASC
       LIMIT 300`,
    )
      .bind(sessionId)
      .all<Record<string, any>>()
  ).results;

  const uniqueProducts = new Set<string>();
  const couponEvents: Array<{ type: string; code: string; occurredAt: string }> = [];
  for (const e of events || []) {
    if (e.event_type === "product_viewed" && (e.product_id || e.product_title)) {
      uniqueProducts.add(String(e.product_id || e.product_title));
    }
    if ((e.event_type === "coupon_copied" || e.event_type === "coupon_applied") && e.coupon_code) {
      couponEvents.push({
        type: e.event_type,
        code: String(e.coupon_code),
        occurredAt: e.occurred_at,
      });
    }
  }

  await bumpEstimatedOps(env.ANALYTICS_DB, 2, 0);

  return {
    session: {
      sessionId: session.session_id,
      visitorId: session.visitor_id,
      guestLabel: formatGuestLabel(session.visitor_id),
      customerRef: session.customer_ref || null,
      isRegistered: Boolean(session.is_registered),
      isReturning: Boolean(session.is_returning),
      startedAt: session.started_at,
      lastActivityAt: session.last_activity_at,
      endedAt: session.ended_at || null,
      durationSeconds: Number(session.duration_seconds || 0),
      location:
        [session.city !== "Unknown" ? session.city : "", session.region, session.country !== "Unknown" ? session.country : ""]
          .filter(Boolean)
          .join(", ") || "Unknown",
      deviceType: session.device_type,
      browserFamily: session.browser_family,
      osFamily: session.os_family,
      trafficSource: session.traffic_source,
      pageViewsCount: Number(session.page_views_count || 0),
      productsViewedCount: uniqueProducts.size || Number(session.product_views_count || 0),
      cartValue: Number(session.cart_value || 0),
      cartItems: safeJsonParse(session.cart_items_summary_json, []),
      couponActivity: couponEvents,
      checkoutStarted: Boolean(session.checkout_started),
      hasPurchased: Boolean(session.has_purchased),
      purchaseValue: Number(session.purchase_value || 0),
      currency: session.currency || "INR",
    },
    timeline: (events || []).map((e) => ({
      eventId: e.event_id,
      eventType: e.event_type,
      pagePath: e.page_path,
      productId: e.product_id,
      productTitle: e.product_title,
      categoryName: e.category_name,
      selectedSize: e.selected_size,
      selectedColor: e.selected_color,
      couponCode: e.coupon_code,
      cartValue: Number(e.cart_value || 0),
      purchaseValue: Number(e.purchase_value || 0),
      metadata: safeJsonParse(e.metadata_json, {}),
      occurredAt: e.occurred_at,
    })),
  };
}

export async function getProductAnalyticsReport(url: URL, env: AnalyticsEnv) {
  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 25)));
  const offset = (page - 1) * limit;
  const search = String(url.searchParams.get("q") || "").trim();
  const resolved = resolveDateFilterRange({
    range: url.searchParams.get("range") || "last_7_days",
    startDate: url.searchParams.get("startDate"),
    endDate: url.searchParams.get("endDate"),
  });

  const whereParts = ["date_ist >= ? AND date_ist <= ?"];
  const bindings: unknown[] = [resolved.startDateIst, resolved.endDateIst];
  if (search) {
    whereParts.push("(product_title LIKE ? OR product_id LIKE ?)");
    bindings.push(`%${search}%`, `%${search}%`);
  }
  const whereClause = whereParts.join(" AND ");

  const countRow = await env.ANALYTICS_DB.prepare(
    `SELECT COUNT(DISTINCT product_id) AS cnt FROM product_analytics WHERE ${whereClause}`,
  )
    .bind(...bindings)
    .first<{ cnt: number }>();

  const rows = (
    await env.ANALYTICS_DB.prepare(
      `SELECT product_id, MAX(product_title) AS product_title,
              SUM(views) AS views, MAX(unique_viewers) AS unique_viewers,
              SUM(size_selections) AS size_selections, SUM(color_selections) AS color_selections,
              SUM(add_to_carts) AS add_to_carts, SUM(remove_from_carts) AS remove_from_carts,
              SUM(wishlist_adds) AS wishlist_adds, SUM(purchases) AS purchases,
              SUM(revenue_inr) AS revenue_inr
       FROM product_analytics
       WHERE ${whereClause}
       GROUP BY product_id
       ORDER BY views DESC, purchases DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(...bindings, limit, offset)
      .all<Record<string, any>>()
  ).results;

  await bumpEstimatedOps(env.ANALYTICS_DB, 2, 0);

  return {
    total: Number(countRow?.cnt || 0),
    page,
    limit,
    items: (rows || []).map((r) => {
      const views = Number(r.views || 0);
      const purchases = Number(r.purchases || 0);
      const adds = Number(r.add_to_carts || 0);
      return {
        productId: r.product_id,
        productTitle: r.product_title || r.product_id,
        views,
        uniqueViewers: Number(r.unique_viewers || 0),
        sizeSelections: Number(r.size_selections || 0),
        colorSelections: Number(r.color_selections || 0),
        addToCarts: adds,
        removeFromCarts: Number(r.remove_from_carts || 0),
        wishlistAdds: Number(r.wishlist_adds || 0),
        purchases,
        revenueInr: Math.round(Number(r.revenue_inr || 0) * 100) / 100,
        addToCartRate: views > 0 ? Math.round((adds / views) * 1000) / 10 : 0,
        conversionRate: views > 0 ? Math.round((purchases / views) * 1000) / 10 : 0,
      };
    }),
  };
}

export async function getTrafficSourcesReport(url: URL, env: AnalyticsEnv) {
  const resolved = resolveDateFilterRange({
    range: url.searchParams.get("range") || "last_7_days",
    startDate: url.searchParams.get("startDate"),
    endDate: url.searchParams.get("endDate"),
  });

  const rows = (
    await env.ANALYTICS_DB.prepare(
      `SELECT source, medium,
              SUM(sessions) AS sessions,
              SUM(checkout_starts) AS checkout_starts,
              SUM(purchases) AS purchases,
              SUM(revenue_inr) AS revenue_inr
       FROM traffic_sources
       WHERE date_ist >= ? AND date_ist <= ?
       GROUP BY source, medium
       ORDER BY sessions DESC, revenue_inr DESC
       LIMIT 50`,
    )
      .bind(resolved.startDateIst, resolved.endDateIst)
      .all<Record<string, any>>()
  ).results;

  await bumpEstimatedOps(env.ANALYTICS_DB, 1, 0);

  return {
    items: (rows || []).map((r) => {
      const sessions = Number(r.sessions || 0);
      const purchases = Number(r.purchases || 0);
      return {
        source: r.source || "Direct",
        medium: r.medium || "none",
        sessions,
        checkoutStarts: Number(r.checkout_starts || 0),
        purchases,
        revenueInr: Math.round(Number(r.revenue_inr || 0) * 100) / 100,
        conversionRate: sessions > 0 ? Math.round((purchases / sessions) * 1000) / 10 : 0,
      };
    }),
  };
}

export async function getAbandonedCartsReport(url: URL, env: AnalyticsEnv) {
  const state = await getSystemState(env.ANALYTICS_DB, env);
  await markStaleCartsAbandoned(env, state.abandon_threshold_minutes);

  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 25)));
  const offset = (page - 1) * limit;
  const statusFilter = String(url.searchParams.get("status") || "all").toLowerCase().trim();
  const resolved = resolveDateFilterRange({
    range: url.searchParams.get("range") || "last_30_days",
    startDate: url.searchParams.get("startDate"),
    endDate: url.searchParams.get("endDate"),
  });

  const allowedStatuses =
    statusFilter === "abandoned"
      ? "('abandoned')"
      : statusFilter === "recovered"
        ? "('recovered')"
        : "('abandoned', 'recovered')";

  const summaryRow = await env.ANALYTICS_DB.prepare(
    `SELECT
      COUNT(CASE WHEN status = 'abandoned' THEN 1 END) AS abandoned_count,
      COALESCE(SUM(CASE WHEN status = 'abandoned' THEN cart_value ELSE 0 END), 0) AS abandoned_value,
      COUNT(CASE WHEN status = 'recovered' THEN 1 END) AS recovered_count,
      COALESCE(SUM(CASE WHEN status = 'recovered' THEN cart_value ELSE 0 END), 0) AS recovered_value
     FROM abandoned_cart_analytics
     WHERE last_activity_at >= ? AND last_activity_at <= ?`,
  )
    .bind(resolved.startUtcIso, resolved.endUtcIso)
    .first<Record<string, number>>();

  const totalRow = await env.ANALYTICS_DB.prepare(
    `SELECT COUNT(*) AS cnt FROM abandoned_cart_analytics
     WHERE status IN ${allowedStatuses} AND last_activity_at >= ? AND last_activity_at <= ?`,
  )
    .bind(resolved.startUtcIso, resolved.endUtcIso)
    .first<{ cnt: number }>();

  const rows = (
    await env.ANALYTICS_DB.prepare(
      `SELECT * FROM abandoned_cart_analytics
       WHERE status IN ${allowedStatuses} AND last_activity_at >= ? AND last_activity_at <= ?
       ORDER BY last_activity_at DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(resolved.startUtcIso, resolved.endUtcIso, limit, offset)
      .all<Record<string, any>>()
  ).results;

  await bumpEstimatedOps(env.ANALYTICS_DB, 3, 1);

  return {
    thresholdMinutes: state.abandon_threshold_minutes,
    summary: {
      abandonedCount: Number(summaryRow?.abandoned_count || 0),
      abandonedValueInr: Math.round(Number(summaryRow?.abandoned_value || 0) * 100) / 100,
      recoveredCount: Number(summaryRow?.recovered_count || 0),
      recoveredValueInr: Math.round(Number(summaryRow?.recovered_value || 0) * 100) / 100,
    },
    total: Number(totalRow?.cnt || 0),
    page,
    limit,
    items: (rows || []).map((r) => ({
      cartId: r.cart_id,
      sessionId: r.session_ref || r.cart_id,
      visitorId: r.visitor_id,
      guestLabel: formatGuestLabel(r.visitor_id),
      customerRef: r.customer_ref || null,
      items: safeJsonParse(r.items_json, []),
      cartValue: Number(r.cart_value || 0),
      currency: r.currency || "INR",
      checkoutStarted: Boolean(r.checkout_started),
      status: r.status as "abandoned" | "recovered",
      lastActivityAt: r.last_activity_at,
      abandonedAt: r.abandoned_at,
      recoveredAt: r.recovered_at,
      orderRef: r.order_ref,
    })),
  };
}

export async function getConversionFunnelReport(url: URL, env: AnalyticsEnv) {
  const todayIst = toIstDateString(new Date());
  await aggregateSingleIstDay(env.ANALYTICS_DB, todayIst);

  const resolved = resolveDateFilterRange({
    range: url.searchParams.get("range") || "last_7_days",
    startDate: url.searchParams.get("startDate"),
    endDate: url.searchParams.get("endDate"),
  });

  const row = await env.ANALYTICS_DB.prepare(
    `SELECT
      COALESCE(SUM(sessions_total), 0) AS sessions_total,
      COALESCE(SUM(product_view_sessions), 0) AS product_view_sessions,
      COALESCE(SUM(add_to_cart_sessions), 0) AS add_to_cart_sessions,
      COALESCE(SUM(checkout_started_sessions), 0) AS checkout_started_sessions,
      COALESCE(SUM(payment_initiated_sessions), 0) AS payment_initiated_sessions,
      COALESCE(SUM(purchase_completed_sessions), 0) AS purchase_completed_sessions
     FROM conversion_analytics
     WHERE date_ist >= ? AND date_ist <= ?`,
  )
    .bind(resolved.startDateIst, resolved.endDateIst)
    .first<Record<string, number>>();

  const stepsRaw = [
    { key: "sessions", label: "All Sessions", count: Number(row?.sessions_total || 0) },
    { key: "product_view", label: "Viewed Product", count: Number(row?.product_view_sessions || 0) },
    { key: "add_to_cart", label: "Added to Bag", count: Number(row?.add_to_cart_sessions || 0) },
    { key: "checkout_started", label: "Started Checkout", count: Number(row?.checkout_started_sessions || 0) },
    { key: "payment_initiated", label: "Initiated Payment", count: Number(row?.payment_initiated_sessions || 0) },
    { key: "purchase_completed", label: "Purchase Completed", count: Number(row?.purchase_completed_sessions || 0) },
  ];

  const baseCount = Math.max(1, stepsRaw[0].count);
  const steps = stepsRaw.map((s, idx) => {
    const prevCount = idx === 0 ? baseCount : Math.max(1, stepsRaw[idx - 1].count);
    const rateFromStart = stepsRaw[0].count > 0 ? Math.round((s.count / baseCount) * 1000) / 10 : 0;
    const stepConversion =
      idx === 0 ? 100 : stepsRaw[idx - 1].count > 0 ? Math.round((s.count / prevCount) * 1000) / 10 : 0;
    return {
      ...s,
      rateFromStart,
      stepConversion,
      dropOffPercent: idx === 0 ? 0 : Math.max(0, Math.round((100 - stepConversion) * 10) / 10),
    };
  });

  await bumpEstimatedOps(env.ANALYTICS_DB, 2, 0);

  return { range: resolved, steps };
}

export async function getStorageReport(env: AnalyticsEnv) {
  const state = await getSystemState(env.ANALYTICS_DB, env);

  // Measure database page size via SQLite PRAGMAs where available (falls back cleanly if unavailable)
  let measuredDatabaseBytes: number | null = null;
  try {
    const pageCount = await env.ANALYTICS_DB.prepare("PRAGMA page_count").first<{ page_count: number }>();
    const pageSize = await env.ANALYTICS_DB.prepare("PRAGMA page_size").first<{ page_size: number }>();
    if (pageCount?.page_count && pageSize?.page_size) {
      measuredDatabaseBytes = Number(pageCount.page_count) * Number(pageSize.page_size);
    }
  } catch {
    measuredDatabaseBytes = null;
  }

  const tables = [
    "visitor_sessions",
    "visitor_events",
    "daily_analytics",
    "product_analytics",
    "traffic_sources",
    "abandoned_cart_analytics",
    "conversion_analytics",
  ] as const;

  const avgRowBytesEstimate: Record<(typeof tables)[number], number> = {
    visitor_sessions: 760,
    visitor_events: 480,
    daily_analytics: 520,
    product_analytics: 240,
    traffic_sources: 200,
    abandoned_cart_analytics: 650,
    conversion_analytics: 180,
  };

  const counts: Record<string, number> = {};
  let totalRows = 0;
  let estimatedBytes = 0;

  for (const tbl of tables) {
    const r = await env.ANALYTICS_DB.prepare(`SELECT COUNT(*) AS cnt FROM ${tbl}`).first<{ cnt: number }>();
    const c = Number(r?.cnt || 0);
    counts[tbl] = c;
    totalRows += c;
    estimatedBytes += c * avgRowBytesEstimate[tbl];
  }

  const recentDailyCounts = (
    await env.ANALYTICS_DB.prepare(
      `SELECT date_ist, page_views, product_views, add_to_cart_events, total_sessions
       FROM daily_analytics
       ORDER BY date_ist DESC
       LIMIT 14`,
    ).all<Record<string, any>>()
  ).results;

  const effectiveBytes = measuredDatabaseBytes ?? estimatedBytes;
  const freeTierBytesLimit = 500 * 1024 * 1024; // Cloudflare D1 500 MB free database benchmark
  const utilizationPercent = Math.round((effectiveBytes / freeTierBytesLimit) * 10000) / 100;

  const warnings: string[] = [];
  if (utilizationPercent >= 80) {
    warnings.push("Database size exceeds 80% of 500 MB free-tier threshold. Consider lowering retention window.");
  } else if (counts.visitor_events > 250_000) {
    warnings.push("High raw visitor_events volume (> 250,000 rows). Verify cron cleanup is scheduled.");
  }

  const diag = await getDiagnosticsState(env.ANALYTICS_DB);

  return {
    measured: {
      databaseBytes: measuredDatabaseBytes,
      totalRecords: totalRows,
      tableCounts: counts,
      lastAggregationAt: state.last_aggregation_at,
      lastCleanupAt: state.last_cleanup_at,
      lastCleanupDeleted: {
        events: Number(state.last_cleanup_deleted_events || 0),
        sessions: Number(state.last_cleanup_deleted_sessions || 0),
        abandonedCarts: Number(state.last_cleanup_deleted_carts || 0),
      },
    },
    diagnostics: {
      lastEventReceivedAt: diag.last_event_received_at,
      lastEventType: diag.last_event_type,
      lastDbInsertAt: diag.last_db_insert_at,
      lastDbWriteOk: Boolean(diag.last_db_write_ok),
      lastErrorAt: diag.last_error_at,
      lastErrorCode: diag.last_error_code,
      lastErrorMessage: diag.last_error_message,
      rejectedEventsCount: Number(diag.rejected_events_count || 0),
      rejectedReasons: safeJsonParse<Record<string, number>>(diag.rejected_reasons_json, {}),
      lastTestEventId: diag.last_test_event_id,
      lastTestEventAt: diag.last_test_event_at,
      lastTestVerifiedAt: diag.last_test_verified_at,
    },
    estimated: {
      logicalPayloadBytes: estimatedBytes,
      readsTotal: Number(state.estimated_reads_total || 0),
      writesTotal: Number(state.estimated_writes_total || 0),
      freeTierLimitBytes: freeTierBytesLimit,
      utilizationPercent,
      note: "Reads, writes, and logical payload bytes are running Worker estimates; PRAGMA databaseBytes is measured when supported by SQLite.",
    },
    settings: {
      trackingEnabled: Boolean(state.tracking_enabled),
      retentionDays: Number(state.retention_days || 7),
      abandonedRetentionDays: Number(state.abandoned_retention_days || 30),
      abandonThresholdMinutes: Number(state.abandon_threshold_minutes || 30),
      onlineWindowMinutes: Number(state.online_window_minutes || 5),
    },
    dailyEventCounts: (recentDailyCounts || []).map((d) => ({
      dateIst: d.date_ist,
      sessions: Number(d.total_sessions || 0),
      pageViews: Number(d.page_views || 0),
      productViews: Number(d.product_views || 0),
      addToCartEvents: Number(d.add_to_cart_events || 0),
    })),
    warnings,
  };
}

export async function updateAnalyticsSettings(
  body: Record<string, unknown>,
  env: AnalyticsEnv,
) {
  const cur = await getSystemState(env.ANALYTICS_DB, env);
  const trackingEnabled =
    typeof body.trackingEnabled === "boolean" ? (body.trackingEnabled ? 1 : 0) : cur.tracking_enabled;
  const retentionDays =
    body.retentionDays !== undefined
      ? Math.min(90, Math.max(1, Math.round(Number(body.retentionDays || 7))))
      : cur.retention_days;
  const abandonedRetentionDays =
    body.abandonedRetentionDays !== undefined
      ? Math.min(180, Math.max(7, Math.round(Number(body.abandonedRetentionDays || 30))))
      : cur.abandoned_retention_days;
  const abandonThresholdMinutes =
    body.abandonThresholdMinutes !== undefined
      ? Math.min(240, Math.max(5, Math.round(Number(body.abandonThresholdMinutes || 30))))
      : cur.abandon_threshold_minutes;
  const onlineWindowMinutes =
    body.onlineWindowMinutes !== undefined
      ? Math.min(30, Math.max(1, Math.round(Number(body.onlineWindowMinutes || 5))))
      : cur.online_window_minutes;

  const nowIso = new Date().toISOString();
  await env.ANALYTICS_DB.prepare(
    `UPDATE analytics_system_state
     SET tracking_enabled = ?,
         retention_days = ?,
         abandoned_retention_days = ?,
         abandon_threshold_minutes = ?,
         online_window_minutes = ?,
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      trackingEnabled,
      retentionDays,
      abandonedRetentionDays,
      abandonThresholdMinutes,
      onlineWindowMinutes,
      nowIso,
      "default",
    )
    .run();

  clearReportCache();
  return getStorageReport(env);
}

export async function triggerMaintenanceNow(env: AnalyticsEnv) {
  const result = await runDailyAggregationAndCleanup(env);
  clearReportCache();
  return result;
}
