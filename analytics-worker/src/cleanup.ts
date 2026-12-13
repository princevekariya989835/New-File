import {
  bumpEstimatedOps,
  getSystemState,
  istDateShift,
  istDayRangeToUtcIso,
  toIstDateString,
  type AnalyticsEnv,
} from "./database";

export async function markStaleCartsAbandoned(
  env: AnalyticsEnv,
  thresholdMinutes?: number,
): Promise<number> {
  const state = await getSystemState(env.ANALYTICS_DB, env);
  const mins = Math.max(5, thresholdMinutes ?? state.abandon_threshold_minutes ?? 30);
  const cutoffIso = new Date(Date.now() - mins * 60_000).toISOString();
  const nowIso = new Date().toISOString();

  const res = await env.ANALYTICS_DB.prepare(
    `UPDATE abandoned_cart_analytics
     SET status = 'abandoned',
         abandoned_at = COALESCE(abandoned_at, ?),
         updated_at = ?
     WHERE status = 'active'
       AND cart_value > 0
       AND last_activity_at < ?`,
  )
    .bind(nowIso, nowIso, cutoffIso)
    .run();

  return Number(res.meta?.changes || 0);
}

/**
 * Idempotently aggregates ground-truth metrics for an explicit IST calendar day (`YYYY-MM-DD`).
 */
export async function aggregateSingleIstDay(
  db: D1Database,
  dateIst: string,
): Promise<void> {
  const { startUtcIso, endUtcIso } = istDayRangeToUtcIso(dateIst, dateIst);
  const nowIso = new Date().toISOString();

  const sessRow = await db
    .prepare(
      `SELECT
        COUNT(*) AS total_sessions,
        COUNT(DISTINCT visitor_id) AS unique_visitors,
        COUNT(DISTINCT CASE WHEN is_returning = 0 THEN visitor_id END) AS new_visitors,
        COUNT(DISTINCT CASE WHEN is_returning = 1 THEN visitor_id END) AS returning_visitors,
        COALESCE(AVG(duration_seconds), 0) AS avg_duration,
        COALESCE(SUM(page_views_count), 0) AS page_views,
        COALESCE(SUM(product_views_count), 0) AS product_views,
        COUNT(DISTINCT CASE WHEN product_views_count > 0 THEN session_id END) AS prod_view_sessions,
        COUNT(DISTINCT CASE WHEN cart_value > 0 OR cart_items_count > 0 THEN session_id END) AS cart_sessions,
        COUNT(DISTINCT CASE WHEN checkout_started = 1 THEN session_id END) AS checkout_sessions,
        COUNT(DISTINCT CASE WHEN payment_initiated = 1 THEN session_id END) AS payment_sessions,
        COUNT(DISTINCT CASE WHEN has_purchased = 1 THEN session_id END) AS purchase_sessions,
        COALESCE(SUM(purchase_value), 0) AS revenue_inr
      FROM visitor_sessions
      WHERE started_at >= ? AND started_at <= ?`,
    )
    .bind(startUtcIso, endUtcIso)
    .first<Record<string, number>>();

  const addEvtRow = await db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM visitor_events
       WHERE event_type = 'added_to_cart' AND occurred_at >= ? AND occurred_at <= ?`,
    )
    .bind(startUtcIso, endUtcIso)
    .first<{ cnt: number }>();

  const abRow = await db
    .prepare(
      `SELECT
        COUNT(CASE WHEN status = 'abandoned' THEN 1 END) AS abandoned_cnt,
        COALESCE(SUM(CASE WHEN status = 'abandoned' THEN cart_value ELSE 0 END), 0) AS abandoned_val,
        COUNT(CASE WHEN status = 'recovered' THEN 1 END) AS recovered_cnt,
        COALESCE(SUM(CASE WHEN status = 'recovered' THEN cart_value ELSE 0 END), 0) AS recovered_val
       FROM abandoned_cart_analytics
       WHERE last_activity_at >= ? AND last_activity_at <= ?`,
    )
    .bind(startUtcIso, endUtcIso)
    .first<Record<string, number>>();

  const devicesRows = await db
    .prepare(
      `SELECT device_type AS k, COUNT(*) AS c
       FROM visitor_sessions WHERE started_at >= ? AND started_at <= ?
       GROUP BY device_type`,
    )
    .bind(startUtcIso, endUtcIso)
    .all<{ k: string; c: number }>();

  const cityRows = await db
    .prepare(
      `SELECT CASE WHEN city != '' AND city != 'Unknown' THEN city ELSE COALESCE(country, 'Unknown') END AS k,
              COUNT(*) AS c
       FROM visitor_sessions WHERE started_at >= ? AND started_at <= ?
       GROUP BY k ORDER BY c DESC LIMIT 12`,
    )
    .bind(startUtcIso, endUtcIso)
    .all<{ k: string; c: number }>();

  const sourceRows = await db
    .prepare(
      `SELECT traffic_source AS k, COUNT(*) AS c
       FROM visitor_sessions WHERE started_at >= ? AND started_at <= ?
       GROUP BY traffic_source ORDER BY c DESC LIMIT 12`,
    )
    .bind(startUtcIso, endUtcIso)
    .all<{ k: string; c: number }>();

  const toMapObj = (rows?: Array<{ k: string; c: number }>) => {
    const out: Record<string, number> = {};
    for (const r of rows || []) {
      if (r.k) out[r.k] = Number(r.c || 0);
    }
    return JSON.stringify(out);
  };

  // Skip writing an empty zero row if there were no sessions at all and no prior record exists
  const totalSessions = Number(sessRow?.total_sessions || 0);
  if (totalSessions === 0 && Number(abRow?.abandoned_cnt || 0) === 0 && Number(abRow?.recovered_cnt || 0) === 0) {
    return;
  }

  await db
    .prepare(
      `INSERT INTO daily_analytics (
        date_ist, unique_visitors, new_visitors, returning_visitors, total_sessions,
        avg_session_duration_sec, page_views, product_views, add_to_cart_events,
        cart_sessions, checkout_started_sessions, payment_initiated_sessions,
        purchases_count, revenue_inr, abandoned_carts_count, abandoned_value_inr,
        recovered_carts_count, recovered_value_inr,
        device_breakdown_json, city_breakdown_json, source_breakdown_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (date_ist) DO UPDATE SET
        unique_visitors = excluded.unique_visitors,
        new_visitors = excluded.new_visitors,
        returning_visitors = excluded.returning_visitors,
        total_sessions = excluded.total_sessions,
        avg_session_duration_sec = excluded.avg_session_duration_sec,
        page_views = excluded.page_views,
        product_views = excluded.product_views,
        add_to_cart_events = excluded.add_to_cart_events,
        cart_sessions = excluded.cart_sessions,
        checkout_started_sessions = excluded.checkout_started_sessions,
        payment_initiated_sessions = excluded.payment_initiated_sessions,
        purchases_count = excluded.purchases_count,
        revenue_inr = excluded.revenue_inr,
        abandoned_carts_count = excluded.abandoned_carts_count,
        abandoned_value_inr = excluded.abandoned_value_inr,
        recovered_carts_count = excluded.recovered_carts_count,
        recovered_value_inr = excluded.recovered_value_inr,
        device_breakdown_json = excluded.device_breakdown_json,
        city_breakdown_json = excluded.city_breakdown_json,
        source_breakdown_json = excluded.source_breakdown_json,
        updated_at = excluded.updated_at`,
    )
    .bind(
      dateIst,
      Number(sessRow?.unique_visitors || 0),
      Number(sessRow?.new_visitors || 0),
      Number(sessRow?.returning_visitors || 0),
      totalSessions,
      Math.round(Number(sessRow?.avg_duration || 0) * 10) / 10,
      Number(sessRow?.page_views || 0),
      Number(sessRow?.product_views || 0),
      Number(addEvtRow?.cnt || 0),
      Number(sessRow?.cart_sessions || 0),
      Number(sessRow?.checkout_sessions || 0),
      Number(sessRow?.payment_sessions || 0),
      Number(sessRow?.purchase_sessions || 0),
      Math.round(Number(sessRow?.revenue_inr || 0) * 100) / 100,
      Number(abRow?.abandoned_cnt || 0),
      Math.round(Number(abRow?.abandoned_val || 0) * 100) / 100,
      Number(abRow?.recovered_cnt || 0),
      Math.round(Number(abRow?.recovered_val || 0) * 100) / 100,
      toMapObj(devicesRows.results),
      toMapObj(cityRows.results),
      toMapObj(sourceRows.results),
      nowIso,
    )
    .run();

  // Synchronize conversion funnel summary
  await db
    .prepare(
      `INSERT INTO conversion_analytics (
        date_ist, sessions_total, product_view_sessions, add_to_cart_sessions,
        checkout_started_sessions, payment_initiated_sessions, purchase_completed_sessions, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (date_ist) DO UPDATE SET
        sessions_total = excluded.sessions_total,
        product_view_sessions = excluded.product_view_sessions,
        add_to_cart_sessions = excluded.add_to_cart_sessions,
        checkout_started_sessions = excluded.checkout_started_sessions,
        payment_initiated_sessions = excluded.payment_initiated_sessions,
        purchase_completed_sessions = excluded.purchase_completed_sessions,
        updated_at = excluded.updated_at`,
    )
    .bind(
      dateIst,
      totalSessions,
      Number(sessRow?.prod_view_sessions || 0),
      Number(sessRow?.cart_sessions || 0),
      Number(sessRow?.checkout_sessions || 0),
      Number(sessRow?.payment_sessions || 0),
      Number(sessRow?.purchase_sessions || 0),
      nowIso,
    )
    .run();

  // Refresh exact per-product unique_viewers count for that day
  const prodUniqueRows = await db
    .prepare(
      `SELECT product_id, COUNT(DISTINCT visitor_id) AS uv
       FROM visitor_events
       WHERE event_type = 'product_viewed' AND product_id IS NOT NULL AND occurred_at >= ? AND occurred_at <= ?
       GROUP BY product_id`,
    )
    .bind(startUtcIso, endUtcIso)
    .all<{ product_id: string; uv: number }>();

  for (const pu of prodUniqueRows.results || []) {
    await db
      .prepare("UPDATE product_analytics SET unique_viewers = ?, updated_at = ? WHERE id = ?")
      .bind(Number(pu.uv || 0), nowIso, `${dateIst}::${pu.product_id}`)
      .run();
  }
}

/**
 * Scheduled job:
 * 1. Marks idle active carts (> threshold) as abandoned.
 * 2. Aggregates IST summaries FIRST (yesterday & today, plus day-before-yesterday safely).
 * 3. Only if aggregation succeeds without error, deletes expired raw events, sessions & old carts.
 */
export async function runDailyAggregationAndCleanup(env: AnalyticsEnv): Promise<{
  ok: true;
  aggregatedDays: string[];
  markedAbandoned: number;
  deletedEvents: number;
  deletedSessions: number;
  deletedAbandonedCarts: number;
  aggregatedAt: string;
  cleanedAt: string;
}> {
  const state = await getSystemState(env.ANALYTICS_DB, env);
  const markedAbandoned = await markStaleCartsAbandoned(env, state.abandon_threshold_minutes);

  const todayIst = toIstDateString(new Date());
  const daysToAggregate = [
    istDateShift(todayIst, -2),
    istDateShift(todayIst, -1),
    todayIst,
  ];

  // Step 1: Complete aggregation cleanly BEFORE any retention deletes
  for (const d of daysToAggregate) {
    await aggregateSingleIstDay(env.ANALYTICS_DB, d);
  }
  const aggregatedAt = new Date().toISOString();

  await env.ANALYTICS_DB.prepare(
    "UPDATE analytics_system_state SET last_aggregation_at = ?, updated_at = ? WHERE id = ?",
  )
    .bind(aggregatedAt, aggregatedAt, "default")
    .run();

  // Step 2: Clean expired raw records strictly AFTER aggregation finishes
  const rawCutoffIso = new Date(
    Date.now() - Math.max(1, state.retention_days) * 86_400_000,
  ).toISOString();
  const abandonedCutoffIso = new Date(
    Date.now() - Math.max(1, state.abandoned_retention_days) * 86_400_000,
  ).toISOString();
  const nowSec = Math.floor(Date.now() / 1000);

  const delEventsRes = await env.ANALYTICS_DB.prepare(
    "DELETE FROM visitor_events WHERE occurred_at < ?",
  )
    .bind(rawCutoffIso)
    .run();

  const delSessionsRes = await env.ANALYTICS_DB.prepare(
    "DELETE FROM visitor_sessions WHERE last_activity_at < ?",
  )
    .bind(rawCutoffIso)
    .run();

  const delCartsRes = await env.ANALYTICS_DB.prepare(
    "DELETE FROM abandoned_cart_analytics WHERE last_activity_at < ?",
  )
    .bind(abandonedCutoffIso)
    .run();

  await env.ANALYTICS_DB.prepare("DELETE FROM analytics_replay_nonces WHERE expires_at < ?")
    .bind(nowSec)
    .run();

  await env.ANALYTICS_DB.prepare("DELETE FROM analytics_rate_limits WHERE window_start < ?")
    .bind(nowSec - 3600)
    .run();

  const deletedEvents = Number(delEventsRes.meta?.changes || 0);
  const deletedSessions = Number(delSessionsRes.meta?.changes || 0);
  const deletedAbandonedCarts = Number(delCartsRes.meta?.changes || 0);
  const cleanedAt = new Date().toISOString();

  await env.ANALYTICS_DB.prepare(
    `UPDATE analytics_system_state
     SET last_cleanup_at = ?,
         last_cleanup_deleted_events = ?,
         last_cleanup_deleted_sessions = ?,
         last_cleanup_deleted_carts = ?,
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(cleanedAt, deletedEvents, deletedSessions, deletedAbandonedCarts, cleanedAt, "default")
    .run();

  await bumpEstimatedOps(env.ANALYTICS_DB, 15, 12);

  return {
    ok: true,
    aggregatedDays: daysToAggregate,
    markedAbandoned,
    deletedEvents,
    deletedSessions,
    deletedAbandonedCarts,
    aggregatedAt,
    cleanedAt,
  };
}
