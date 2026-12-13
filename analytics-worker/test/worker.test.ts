import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { buildCanonicalSignatureMessage, hmacSha256Hex } from "../src/auth";
import { runDailyAggregationAndCleanup } from "../src/cleanup";
import type { AnalyticsEnv } from "../src/database";
import worker from "../src/index";

/** Lightweight SQLite-backed D1Database adapter using Node 24's built-in node:sqlite. */
function createSqliteD1Adapter(sqlite: DatabaseSync): D1Database {
  const execStmt = (query: string, params: unknown[]) => {
    const cleanParams = params.map((p) => (p === undefined ? null : p));
    const stmt = sqlite.prepare(query);
    return { stmt, cleanParams };
  };

  return {
    prepare(query: string) {
      let boundParams: unknown[] = [];
      const prepared: any = {
        bind(...values: unknown[]) {
          boundParams = values;
          return prepared;
        },
        async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
          const { stmt, cleanParams } = execStmt(query, boundParams);
          const row = stmt.get(...(cleanParams as any[])) as Record<string, any> | undefined;
          if (!row) return null;
          if (colName) return (row[colName] ?? null) as T;
          return { ...row } as T;
        },
        async run() {
          const { stmt, cleanParams } = execStmt(query, boundParams);
          const qLower = query.trim().toLowerCase();
          if (qLower.startsWith("select") || qLower.includes(" returning ")) {
            const rows = stmt.all(...(cleanParams as any[])) as any[];
            return {
              results: rows.map((r) => ({ ...r })),
              success: true,
              meta: { changes: rows.length },
            };
          }
          const info = stmt.run(...(cleanParams as any[]));
          return {
            results: [],
            success: true,
            meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) },
          };
        },
        async all<T = Record<string, unknown>>() {
          const { stmt, cleanParams } = execStmt(query, boundParams);
          const rows = stmt.all(...(cleanParams as any[])) as any[];
          return {
            results: rows.map((r) => ({ ...r }) as T),
            success: true,
            meta: { changes: 0 },
          };
        },
        async raw() {
          const { stmt, cleanParams } = execStmt(query, boundParams);
          const rows = stmt.all(...(cleanParams as any[])) as Record<string, any>[];
          return rows.map((r) => Object.values(r));
        },
      };
      return prepared;
    },
    async batch(statements: any[]) {
      const results = [];
      for (const s of statements) {
        results.push(await s.run());
      }
      return results;
    },
    async exec(query: string) {
      sqlite.exec(query);
      return { count: 1, duration: 1 };
    },
    async dump() {
      return new ArrayBuffer(0);
    },
  } as unknown as D1Database;
}

const TEST_SECRET = "riotous_test_analytics_shared_secret_123456";

async function signedFetch(
  env: AnalyticsEnv,
  method: "GET" | "POST",
  pathWithQuery: string,
  bodyObj?: unknown,
  overrides?: { secret?: string; timestamp?: string; requestId?: string; signature?: string; rawBody?: string },
) {
  const url = `https://riotous-analytics.princevekariya989835.workers.dev${pathWithQuery}`;
  const rawBody = overrides?.rawBody ?? (method === "GET" || bodyObj === undefined ? "" : JSON.stringify(bodyObj));
  const ts = overrides?.timestamp ?? String(Math.floor(Date.now() / 1000));
  const requestId = overrides?.requestId ?? `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  const canonical = await buildCanonicalSignatureMessage({
    timestamp: ts,
    requestId,
    method,
    pathWithQuery,
    rawBody,
  });
  const sig = overrides?.signature ?? (await hmacSha256Hex(overrides?.secret ?? env.ANALYTICS_SECRET, canonical));

  const req = new Request(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-analytics-timestamp": ts,
      "x-analytics-request-id": requestId,
      "x-analytics-signature": sig,
    },
    body: method === "GET" ? undefined : rawBody,
  });

  return worker.fetch(req, env, { waitUntil() {}, passThroughOnException() {} } as any);
}

async function main() {
  console.log("Running standalone Account 2 Analytics Worker test suite (real node:sqlite + 0001_analytics_schema.sql)...");

  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  const migrationSql = fs.readFileSync(
    path.resolve(process.cwd(), "migrations/0001_analytics_schema.sql"),
    "utf8",
  );
  sqlite.exec(migrationSql);

  const env: AnalyticsEnv = {
    ANALYTICS_DB: createSqliteD1Adapter(sqlite),
    ANALYTICS_SECRET: TEST_SECRET,
    DEFAULT_TIMEZONE: "Asia/Kolkata",
    RETENTION_DAYS: "7",
    ABANDONED_RETENTION_DAYS: "30",
    ONLINE_WINDOW_MINUTES: "5",
    ABANDON_THRESHOLD_MINUTES: "30",
  };

  // 1. Health & D1 connectivity
  const healthRes = await worker.fetch(new Request("https://analytics.local/health"), env, {} as any);
  assert.equal(healthRes.status, 200);
  const healthJson: any = await healthRes.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.database, "connected");
  console.log("✓ Worker /health & D1 connectivity passed");

  // 2. HMAC authentication, expired timestamp, replay protection & payload size limit
  const unauthRes = await worker.fetch(
    new Request("https://analytics.local/v1/reports/overview"),
    env,
    {} as any,
  );
  assert.equal(unauthRes.status, 401);

  const badSigRes = await signedFetch(env, "GET", "/v1/reports/overview", undefined, {
    secret: "wrong_secret_value_for_test_12345",
  });
  assert.equal(badSigRes.status, 401);

  const expiredRes = await signedFetch(env, "GET", "/v1/reports/overview", undefined, {
    timestamp: String(Math.floor(Date.now() / 1000) - 600),
  });
  assert.equal(expiredRes.status, 401);

  const fixedReqId = "req_replay_check_0001";
  const replayFirst = await signedFetch(env, "GET", "/v1/reports/overview", undefined, {
    requestId: fixedReqId,
  });
  assert.equal(replayFirst.status, 200);
  const replaySecond = await signedFetch(env, "GET", "/v1/reports/overview", undefined, {
    requestId: fixedReqId,
  });
  assert.equal(replaySecond.status, 409);

  const oversizedBody = JSON.stringify({ events: [{ padding: "x".repeat(140 * 1024) }] });
  const sizeLimitRes = await signedFetch(env, "POST", "/v1/events/batch", undefined, {
    rawBody: oversizedBody,
  });
  assert.equal(sizeLimitRes.status, 413);
  console.log("✓ Missing headers, bad HMAC, expired signature, replay attack, and 128 KB cap passed");

  // 3. Guest visitor journey, deduplication, PII scrubbing & untrusted browser purchase block
  const now = Date.now();
  const guestEvents = [
    {
      eventId: "evt_g1_start",
      sessionId: "sess_guest_1",
      visitorId: "vis_alpha999",
      eventType: "session_started",
      occurredAt: new Date(now - 120_000).toISOString(),
      pagePath: "/?utm_source=instagram&token=secret123",
      country: "IN",
      city: "Surat",
      deviceType: "mobile",
      browserFamily: "Instagram",
      osFamily: "Android",
      trafficSource: "Instagram",
      trafficMedium: "social",
    },
    {
      eventId: "evt_g1_prod",
      sessionId: "sess_guest_1",
      visitorId: "vis_alpha999",
      eventType: "product_viewed",
      occurredAt: new Date(now - 90_000).toISOString(),
      pagePath: "/product/oversized-black-tee?email=test@example.com",
      productId: "prod_tee_blk",
      productTitle: "Oversized Black Tee",
      categoryName: "Oversized Tees",
      country: "IN",
      city: "Surat",
      deviceType: "mobile",
      browserFamily: "Instagram",
      osFamily: "Android",
      trafficSource: "Instagram",
    },
    {
      eventId: "evt_g1_size",
      sessionId: "sess_guest_1",
      visitorId: "vis_alpha999",
      eventType: "size_selected",
      occurredAt: new Date(now - 75_000).toISOString(),
      pagePath: "/product/oversized-black-tee",
      productId: "prod_tee_blk",
      productTitle: "Oversized Black Tee",
      selectedSize: "XL",
    },
    {
      eventId: "evt_g1_bag",
      sessionId: "sess_guest_1",
      visitorId: "vis_alpha999",
      eventType: "added_to_cart",
      occurredAt: new Date(now - 60_000).toISOString(),
      pagePath: "/product/oversized-black-tee",
      productId: "prod_tee_blk",
      productTitle: "Oversized Black Tee",
      selectedSize: "XL",
      cartValue: 1398,
      cartItemsCount: 2,
      cartItems: [{ productId: "prod_tee_blk", title: "Oversized Black Tee", size: "XL", qty: 2, price: 699 }],
    },
    {
      eventId: "evt_g1_cpn",
      sessionId: "sess_guest_1",
      visitorId: "vis_alpha999",
      eventType: "coupon_applied",
      occurredAt: new Date(now - 45_000).toISOString(),
      pagePath: "/checkout",
      couponCode: "rio20",
      cartValue: 1398,
    },
    // Untrusted browser claim of purchase MUST be ignored
    {
      eventId: "evt_g1_fake_pur",
      sessionId: "sess_guest_1",
      visitorId: "vis_alpha999",
      eventType: "purchase_completed",
      verifiedServer: false,
      purchaseValue: 99999,
      occurredAt: new Date(now - 30_000).toISOString(),
      pagePath: "/checkout",
    },
  ];

  const ingest1 = await signedFetch(env, "POST", "/v1/events/batch", { events: guestEvents });
  assert.equal(ingest1.status, 202);
  const ingestJson1: any = await ingest1.json();
  assert.equal(ingestJson1.accepted, 5); // 6th untrusted purchase rejected!

  // Resending same batch deduplicates 100% cleanly
  const ingestDup = await signedFetch(env, "POST", "/v1/events/batch", { events: guestEvents });
  const ingestDupJson: any = await ingestDup.json();
  assert.equal(ingestDupJson.deduplicated, 5);
  assert.equal(ingestDupJson.accepted, 0);

  // Query string scrubbed (no ?email=...)
  const journeyRes = await signedFetch(env, "GET", "/v1/reports/journey/sess_guest_1");
  assert.equal(journeyRes.status, 200);
  const journey: any = await journeyRes.json();
  assert.equal(journey.session.guestLabel, "Guest #PHA999");
  assert.equal(journey.session.hasPurchased, false);
  assert.equal(journey.session.purchaseValue, 0);
  assert.ok(journey.timeline.every((t: any) => !String(t.pagePath).includes("test@example.com")));
  console.log("✓ Guest tracking, deduplication, PII scrubbing, journey timeline & spoofed purchase block passed");

  // 4. Verified server-side purchase event & automatic abandoned cart recovery
  const regPurchaseEvent = {
    eventId: "pur_ord_verified_101",
    sessionId: "sess_guest_1",
    visitorId: "vis_alpha999",
    customerRef: "C-1234567890ABCDEF",
    isRegistered: true,
    eventType: "purchase_completed",
    verifiedServer: true,
    orderRef: "ord_verified_101",
    occurredAt: new Date(now - 10_000).toISOString(),
    pagePath: "/checkout",
    productId: "prod_tee_blk",
    productTitle: "Oversized Black Tee",
    purchaseValue: 1188.3,
    currency: "INR",
  };
  await signedFetch(env, "POST", "/v1/events/batch", { events: [regPurchaseEvent] });
  // Duplicate webhook retry of same purchase event must deduplicate
  await signedFetch(env, "POST", "/v1/events/batch", { events: [regPurchaseEvent] });

  const abRecoveredRes = await signedFetch(env, "GET", "/v1/reports/abandoned-carts?range=today&status=recovered");
  const abRecovered: any = await abRecoveredRes.json();
  assert.equal(abRecovered.items.length, 1);
  assert.equal(abRecovered.items[0].status, "recovered");

  // 5. Same returning visitor on a second IST day -> period uniqueVisitors MUST be 1, never summed to 2!
  const yesterdayIso = new Date(now - 24 * 3600 * 1000).toISOString();
  await signedFetch(env, "POST", "/v1/events/batch", {
    events: [
      {
        eventId: "evt_yest_1",
        sessionId: "sess_guest_yest",
        visitorId: "vis_alpha999", // SAME visitor!
        eventType: "page_viewed",
        occurredAt: yesterdayIso,
        pagePath: "/",
        trafficSource: "Direct",
      },
    ],
  });

  // Also test stale cart (> 35 mins ago) marks abandoned & survives 7-day session expiry
  const staleIso = new Date(now - 40 * 60_000).toISOString();
  await signedFetch(env, "POST", "/v1/events/batch", {
    events: [
      {
        eventId: "evt_ab_start",
        sessionId: "sess_abandoned_1",
        visitorId: "vis_abandoned_xyz",
        eventType: "added_to_cart",
        occurredAt: staleIso,
        pagePath: "/shop",
        productId: "prod_denim_1",
        productTitle: "Wide-Leg Denim",
        cartValue: 2199,
        cartItemsCount: 1,
        cartItems: [{ productId: "prod_denim_1", title: "Wide-Leg Denim", size: "32", qty: 1, price: 2199 }],
      },
    ],
  });

  // Live visitors: sess_guest_1 is within 5m; sess_abandoned_1 (40m ago) is NOT live!
  const liveRes = await signedFetch(env, "GET", "/v1/reports/live");
  const liveJson: any = await liveRes.json();
  assert.equal(liveJson.total, 1);
  assert.equal(liveJson.items[0].sessionId, "sess_guest_1");

  // Overview multi-day unique check: 2 visitors total (vis_alpha999 across 2 days + vis_abandoned_xyz)
  const ovRes = await signedFetch(env, "GET", "/v1/reports/overview?range=last_7_days");
  const ov: any = await ovRes.json();
  assert.equal(ov.summary.uniqueVisitors, 2);
  assert.equal(ov.summary.totalSessions, 3);
  assert.equal(ov.summary.attributedRevenueInr, 1188.3);
  assert.equal(ov.summary.abandonedCarts, 1);
  console.log("✓ Multi-day distinct visitor accuracy, live 5m window, verified revenue & abandoned carts passed");

  // 6. Aggregation & retention cleanup (8-day old session expires while 8-day old abandoned cart survives!)
  const eightDaysAgoIso = new Date(now - 8 * 86_400_000).toISOString();
  await signedFetch(env, "POST", "/v1/events/batch", {
    events: [
      {
        eventId: "evt_old_8d",
        sessionId: "sess_old_8d",
        visitorId: "vis_old_8d",
        eventType: "added_to_cart",
        occurredAt: eightDaysAgoIso,
        pagePath: "/product/legacy-drop",
        cartValue: 999,
        cartItemsCount: 1,
      },
    ],
  });

  const maint = await runDailyAggregationAndCleanup(env);
  assert.ok(maint.deletedEvents >= 1, "Expired >7d raw events must be cleaned");
  assert.ok(maint.deletedSessions >= 1, "Expired >7d sessions must be cleaned");

  const survivingCart = await env.ANALYTICS_DB.prepare(
    "SELECT status, session_ref FROM abandoned_cart_analytics WHERE cart_id = ?",
  )
    .bind("sess_old_8d")
    .first<{ status: string; session_ref: string | null }>();
  assert.ok(survivingCart, "Abandoned cart (30d retention) must outlive 7d session deletion");
  assert.equal(survivingCart?.session_ref, null, "FK ON DELETE SET NULL preserved cart row safely");

  const storageRes = await signedFetch(env, "GET", "/v1/reports/storage");
  const storage: any = await storageRes.json();
  assert.ok(storage.measured.databaseBytes !== null && storage.measured.databaseBytes > 0);
  assert.ok(storage.measured.lastAggregationAt);
  assert.ok(storage.measured.lastCleanupAt);
  assert.ok(storage.diagnostics, "Storage report must expose diagnostics");
  assert.ok(storage.diagnostics.rejectedEventsCount >= 1, "Rejected diagnostic counters tracked");

  // 6b. Synthetic diagnostic test event verifies D1 write cleanly WITHOUT adding real visitor/session rows
  const preDiagCounts = await env.ANALYTICS_DB.prepare(
    "SELECT (SELECT COUNT(*) FROM visitor_sessions) AS sess, (SELECT COUNT(*) FROM visitor_events) AS evts",
  ).first<{ sess: number; evts: number }>();

  const diagRes = await signedFetch(env, "POST", "/v1/events/batch", {
    events: [
      {
        eventId: "diag_test_evt_99",
        sessionId: "diag_test_sess_99",
        visitorId: "diag_test_vis_99",
        eventType: "diagnostic_test",
        isSyntheticTest: true,
        verifiedServer: true,
        pagePath: "/admin/analytics",
      },
    ],
  });
  assert.equal(diagRes.status, 202);
  const diagJson: any = await diagRes.json();
  assert.equal(diagJson.verifiedDbWrite, true);

  const postDiagCounts = await env.ANALYTICS_DB.prepare(
    "SELECT (SELECT COUNT(*) FROM visitor_sessions) AS sess, (SELECT COUNT(*) FROM visitor_events) AS evts",
  ).first<{ sess: number; evts: number }>();
  assert.equal(postDiagCounts?.sess, preDiagCounts?.sess, "Synthetic diagnostic must not add customer sessions");
  assert.equal(postDiagCounts?.evts, preDiagCounts?.evts, "Synthetic diagnostic must not add customer events");

  const storageAfterDiag: any = await (await signedFetch(env, "GET", "/v1/reports/storage")).json();
  assert.ok(storageAfterDiag.diagnostics.lastTestVerifiedAt);
  assert.equal(storageAfterDiag.diagnostics.lastDbWriteOk, true);

  // 7. Privacy visitor erasure removes visitor sessions & carts cleanly
  const eraseRes = await signedFetch(env, "POST", "/v1/privacy/erase", {
    visitorId: "vis_abandoned_xyz",
  });
  assert.equal(eraseRes.status, 200);
  const afterErase = await env.ANALYTICS_DB.prepare(
    "SELECT COUNT(*) AS cnt FROM visitor_sessions WHERE visitor_id = ?",
  )
    .bind("vis_abandoned_xyz")
    .first<{ cnt: number }>();
  assert.equal(Number(afterErase?.cnt || 0), 0);

  console.log("✓ Retention cron, 30d abandoned-cart preservation, storage telemetry & privacy erasure passed");
  console.log("\nALL ANALYTICS WORKER TESTS PASSED.");
}

main().catch((err) => {
  console.error("Analytics Worker test suite failed:", err);
  process.exit(1);
});
