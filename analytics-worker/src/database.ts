/// <reference types="@cloudflare/workers-types" />

export interface AnalyticsEnv {
  ANALYTICS_DB: D1Database;
  ANALYTICS_SECRET: string;
  DEFAULT_TIMEZONE?: string;
  RETENTION_DAYS?: string;
  ABANDONED_RETENTION_DAYS?: string;
  ONLINE_WINDOW_MINUTES?: string;
  ABANDON_THRESHOLD_MINUTES?: string;
}

export interface SystemStateRow {
  id: string;
  tracking_enabled: number;
  retention_days: number;
  abandoned_retention_days: number;
  abandon_threshold_minutes: number;
  online_window_minutes: number;
  last_aggregation_at: string | null;
  last_cleanup_at: string | null;
  last_cleanup_deleted_events: number;
  last_cleanup_deleted_sessions: number;
  last_cleanup_deleted_carts: number;
  estimated_writes_total: number;
  estimated_reads_total: number;
  updated_at: string;
}

const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30 Asia/Kolkata

export function toIstDateString(utcInput: Date | string | number = new Date()): string {
  const ms =
    utcInput instanceof Date
      ? utcInput.getTime()
      : typeof utcInput === "number"
        ? utcInput
        : Date.parse(utcInput);
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  return new Date(safeMs + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function toIstHour(utcInput: Date | string | number = new Date()): number {
  const ms =
    utcInput instanceof Date
      ? utcInput.getTime()
      : typeof utcInput === "number"
        ? utcInput
        : Date.parse(utcInput);
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  return new Date(safeMs + IST_OFFSET_MS).getUTCHours();
}

export function istDateShift(baseDateIst: string, deltaDays: number): string {
  const [y, m, d] = baseDateIst.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/** Converts an Asia/Kolkata YYYY-MM-DD day boundary to UTC ISO timestamps. */
export function istDayRangeToUtcIso(startDateIst: string, endDateIst: string): {
  startUtcIso: string;
  endUtcIso: string;
} {
  const [sy, sm, sd] = startDateIst.split("-").map(Number);
  const [ey, em, ed] = endDateIst.split("-").map(Number);
  const startUtcMs = Date.UTC(sy, (sm || 1) - 1, sd || 1, 0, 0, 0, 0) - IST_OFFSET_MS;
  const endUtcMs = Date.UTC(ey, (em || 1) - 1, ed || 1, 23, 59, 59, 999) - IST_OFFSET_MS;
  return {
    startUtcIso: new Date(startUtcMs).toISOString(),
    endUtcIso: new Date(endUtcMs).toISOString(),
  };
}

export function resolveDateFilterRange(params: {
  range?: string | null;
  startDate?: string | null;
  endDate?: string | null;
}): {
  rangeKey: string;
  startDateIst: string;
  endDateIst: string;
  startUtcIso: string;
  endUtcIso: string;
} {
  const todayIst = toIstDateString(new Date());
  const normalized = String(params.range || "last_7_days").toLowerCase().trim();

  let startDateIst = istDateShift(todayIst, -6);
  let endDateIst = todayIst;

  if (normalized === "today") {
    startDateIst = todayIst;
    endDateIst = todayIst;
  } else if (normalized === "yesterday") {
    const yest = istDateShift(todayIst, -1);
    startDateIst = yest;
    endDateIst = yest;
  } else if (normalized === "last_7_days") {
    startDateIst = istDateShift(todayIst, -6);
    endDateIst = todayIst;
  } else if (normalized === "last_30_days") {
    startDateIst = istDateShift(todayIst, -29);
    endDateIst = todayIst;
  } else if (normalized === "last_90_days") {
    startDateIst = istDateShift(todayIst, -89);
    endDateIst = todayIst;
  } else if (normalized === "custom" && params.startDate && params.endDate) {
    const validRe = /^\d{4}-\d{2}-\d{2}$/;
    if (validRe.test(params.startDate) && validRe.test(params.endDate)) {
      startDateIst = params.startDate <= params.endDate ? params.startDate : params.endDate;
      endDateIst = params.startDate <= params.endDate ? params.endDate : params.startDate;
    }
  }

  const { startUtcIso, endUtcIso } = istDayRangeToUtcIso(startDateIst, endDateIst);
  return {
    rangeKey: normalized,
    startDateIst,
    endDateIst,
    startUtcIso,
    endUtcIso,
  };
}

export function formatGuestLabel(visitorId: string): string {
  const alnum = String(visitorId || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
  const suffix = (alnum.slice(-6) || "ANON01").padStart(6, "0");
  return `Guest #${suffix}`;
}

export function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string") return (raw as T) ?? fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function getSystemState(db: D1Database, env?: Partial<AnalyticsEnv>): Promise<SystemStateRow> {
  const defaultRet = Math.max(1, Number(env?.RETENTION_DAYS || 7) || 7);
  const defaultAbRet = Math.max(1, Number(env?.ABANDONED_RETENTION_DAYS || 30) || 30);
  const defaultThresh = Math.max(5, Number(env?.ABANDON_THRESHOLD_MINUTES || 30) || 30);
  const defaultOnline = Math.max(1, Number(env?.ONLINE_WINDOW_MINUTES || 5) || 5);

  const row = await db
    .prepare("SELECT * FROM analytics_system_state WHERE id = ? LIMIT 1")
    .bind("default")
    .first<SystemStateRow>();

  if (row) return row;

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO analytics_system_state (
        id, tracking_enabled, retention_days, abandoned_retention_days,
        abandon_threshold_minutes, online_window_minutes, updated_at
      ) VALUES (?, 1, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
    )
    .bind("default", defaultRet, defaultAbRet, defaultThresh, defaultOnline, now)
    .run();

  return {
    id: "default",
    tracking_enabled: 1,
    retention_days: defaultRet,
    abandoned_retention_days: defaultAbRet,
    abandon_threshold_minutes: defaultThresh,
    online_window_minutes: defaultOnline,
    last_aggregation_at: null,
    last_cleanup_at: null,
    last_cleanup_deleted_events: 0,
    last_cleanup_deleted_sessions: 0,
    last_cleanup_deleted_carts: 0,
    estimated_writes_total: 0,
    estimated_reads_total: 0,
    updated_at: now,
  };
}

export async function bumpEstimatedOps(
  db: D1Database,
  readsDelta: number,
  writesDelta: number,
): Promise<void> {
  if (readsDelta <= 0 && writesDelta <= 0) return;
  try {
    await db
      .prepare(
        `UPDATE analytics_system_state
         SET estimated_reads_total = estimated_reads_total + ?,
             estimated_writes_total = estimated_writes_total + ?
         WHERE id = ?`,
      )
      .bind(Math.max(0, Math.round(readsDelta)), Math.max(0, Math.round(writesDelta)), "default")
      .run();
  } catch {
    /* non-fatal counter update */
  }
}

export interface DiagnosticsRow {
  id: string;
  last_event_received_at: string | null;
  last_event_type: string | null;
  last_db_insert_at: string | null;
  last_db_write_ok: number;
  last_error_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  rejected_events_count: number;
  rejected_reasons_json: string;
  last_test_event_id: string | null;
  last_test_event_at: string | null;
  last_test_verified_at: string | null;
  updated_at: string;
}

const _diagInitializedDbs = new WeakSet<object>();

export async function ensureDiagnosticsTable(db: D1Database): Promise<void> {
  if (_diagInitializedDbs.has(db as unknown as object)) return;
  try {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS analytics_diagnostics (
          id TEXT PRIMARY KEY DEFAULT 'default',
          last_event_received_at TEXT,
          last_event_type TEXT,
          last_db_insert_at TEXT,
          last_db_write_ok INTEGER NOT NULL DEFAULT 1,
          last_error_at TEXT,
          last_error_code TEXT,
          last_error_message TEXT,
          rejected_events_count INTEGER NOT NULL DEFAULT 0,
          rejected_reasons_json TEXT NOT NULL DEFAULT '{}',
          last_test_event_id TEXT,
          last_test_event_at TEXT,
          last_test_verified_at TEXT,
          updated_at TEXT NOT NULL
        )`,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO analytics_diagnostics (id, last_db_write_ok, updated_at)
         VALUES ('default', 1, ?) ON CONFLICT (id) DO NOTHING`,
      )
      .bind(new Date().toISOString())
      .run();
    _diagInitializedDbs.add(db as unknown as object);
  } catch {
    /* non-fatal DDL safeguard */
  }
}

export async function getDiagnosticsState(db: D1Database): Promise<DiagnosticsRow> {
  await ensureDiagnosticsTable(db);
  const row = await db
    .prepare("SELECT * FROM analytics_diagnostics WHERE id = ? LIMIT 1")
    .bind("default")
    .first<DiagnosticsRow>();
  if (row) return row;
  const now = new Date().toISOString();
  return {
    id: "default",
    last_event_received_at: null,
    last_event_type: null,
    last_db_insert_at: null,
    last_db_write_ok: 1,
    last_error_at: null,
    last_error_code: null,
    last_error_message: null,
    rejected_events_count: 0,
    rejected_reasons_json: "{}",
    last_test_event_id: null,
    last_test_event_at: null,
    last_test_verified_at: null,
    updated_at: now,
  };
}

export async function recordDiagnosticsBatchOutcome(
  db: D1Database,
  params: {
    receivedAt: string;
    lastEventType?: string | null;
    inserted?: boolean;
    rejectedDelta?: number;
    rejectedReasons?: Record<string, number>;
    errorCode?: string | null;
    errorMessage?: string | null;
    testEventId?: string | null;
    testVerifiedAt?: string | null;
  },
): Promise<void> {
  try {
    const cur = await getDiagnosticsState(db);
    const mergedReasons = safeJsonParse<Record<string, number>>(cur.rejected_reasons_json, {});
    if (params.rejectedReasons) {
      for (const [k, v] of Object.entries(params.rejectedReasons)) {
        const key = String(k || "rejected").slice(0, 64);
        mergedReasons[key] = (mergedReasons[key] || 0) + Math.max(0, Number(v || 0));
      }
    }
    const nowIso = new Date().toISOString();
    const hasError = Boolean(params.errorCode || params.errorMessage);
    await db
      .prepare(
        `UPDATE analytics_diagnostics
         SET last_event_received_at = COALESCE(?, last_event_received_at),
             last_event_type = COALESCE(?, last_event_type),
             last_db_insert_at = CASE WHEN ? = 1 THEN ? ELSE last_db_insert_at END,
             last_db_write_ok = CASE WHEN ? = 1 THEN 1 WHEN ? = 1 THEN 0 ELSE last_db_write_ok END,
             last_error_at = CASE WHEN ? = 1 THEN ? ELSE last_error_at END,
             last_error_code = CASE WHEN ? = 1 THEN ? WHEN ? = 1 THEN NULL ELSE last_error_code END,
             last_error_message = CASE WHEN ? = 1 THEN ? WHEN ? = 1 THEN NULL ELSE last_error_message END,
             rejected_events_count = rejected_events_count + ?,
             rejected_reasons_json = ?,
             last_test_event_id = COALESCE(?, last_test_event_id),
             last_test_event_at = CASE WHEN ? IS NOT NULL THEN ? ELSE last_test_event_at END,
             last_test_verified_at = COALESCE(?, last_test_verified_at),
             updated_at = ?
         WHERE id = 'default'`,
      )
      .bind(
        params.receivedAt || null,
        params.lastEventType ? String(params.lastEventType).slice(0, 48) : null,
        params.inserted ? 1 : 0,
        nowIso,
        params.inserted ? 1 : 0,
        hasError ? 1 : 0,
        hasError ? 1 : 0,
        nowIso,
        hasError ? 1 : 0,
        params.errorCode ? String(params.errorCode).slice(0, 64) : null,
        params.inserted ? 1 : 0,
        hasError ? 1 : 0,
        params.errorMessage ? String(params.errorMessage).slice(0, 200) : null,
        params.inserted ? 1 : 0,
        Math.max(0, Math.round(Number(params.rejectedDelta || 0))),
        JSON.stringify(mergedReasons),
        params.testEventId ? String(params.testEventId).slice(0, 64) : null,
        params.testEventId ? String(params.testEventId) : null,
        nowIso,
        params.testVerifiedAt || null,
        nowIso,
      )
      .run();
  } catch {
    /* diagnostics updates must never block ingestion or reporting */
  }
}

export function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Content-Type-Options": "nosniff",
      ...(extraHeaders || {}),
    },
  });
}
