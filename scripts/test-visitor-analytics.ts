import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { processClientAnalyticsIngest } from "../src/routes/api/analytics.track";
import { processVisitorSelfErase } from "../src/routes/api/analytics.privacy";
import {
  derivePseudonymousCustomerRef,
  emitVerifiedServerPurchaseEvent,
  getAnalyticsBridgeConfig,
  getMainWorkerAnalyticsDiagnostics,
  isAnalyticsEnabled,
  isIdentifiableBot,
  setAnalyticsTransportForTest,
  signedAnalyticsRequest,
} from "../src/lib/visitor-analytics.server";
import serverEntry from "../src/server";
import { signToken } from "../src/lib/auth.server";
import { assertAdmin, hasStaffPermission } from "../src/lib/admin-utils";
import { buildCanonicalSignatureMessage, hmacSha256Hex } from "../analytics-worker/src/auth";
import worker from "../analytics-worker/src/index";
import type { AnalyticsEnv } from "../analytics-worker/src/database";

function createSqliteD1(sqlite: DatabaseSync): D1Database {
  return {
    prepare(query: string) {
      let bound: unknown[] = [];
      const self: any = {
        bind(...v: unknown[]) {
          bound = v;
          return self;
        },
        async first(col?: string) {
          const stmt = sqlite.prepare(query);
          const row = stmt.get(...(bound.map((x) => (x === undefined ? null : x)) as any[])) as any;
          if (!row) return null;
          return col ? row[col] ?? null : { ...row };
        },
        async run() {
          const stmt = sqlite.prepare(query);
          const qLow = query.trim().toLowerCase();
          const params = bound.map((x) => (x === undefined ? null : x)) as any[];
          if (qLow.startsWith("select") || qLow.includes(" returning ")) {
            const rows = stmt.all(...params) as any[];
            return { results: rows.map((r) => ({ ...r })), success: true, meta: { changes: rows.length } };
          }
          const info = stmt.run(...params);
          return { results: [], success: true, meta: { changes: Number(info.changes || 0) } };
        },
        async all() {
          const stmt = sqlite.prepare(query);
          const rows = stmt.all(...(bound.map((x) => (x === undefined ? null : x)) as any[])) as any[];
          return { results: rows.map((r) => ({ ...r })), success: true, meta: { changes: 0 } };
        },
      };
      return self;
    },
    async batch(stmts: any[]) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  } as unknown as D1Database;
}

async function main() {
  console.log("Running RIOTOUS Account 1 <-> Account 2 Visitor Analytics Bridge Tests...");

  // Ensure main D1 schema was NEVER modified for analytics tables
  const initialSchemaSql = fs.readFileSync("migrations/0001_initial_d1_schema.sql", "utf8");
  const allMigrations = fs.readdirSync("migrations");
  for (const m of allMigrations) {
    const sqlText = fs.readFileSync(`migrations/${m}`, "utf8");
    assert.ok(!sqlText.includes("CREATE TABLE IF NOT EXISTS visitor_events"), "Main D1 must never store analytics tables");
  }
  assert.ok(initialSchemaSql.includes("orders"));
  console.log("✓ Main D1 schema isolation verified");

  const secret = "riotous_bridge_shared_secret_987654321";
  process.env.AUTH_SECRET = process.env.AUTH_SECRET || "riotous_test_auth_secret_minimum_32_chars";
  process.env.ANALYTICS_API_URL = "https://riotous-analytics.princevekariya989835.workers.dev";
  process.env.ANALYTICS_SECRET = secret;

  // 1. Emergency switch defaults OFF when unset or false
  delete process.env.ANALYTICS_ENABLED;
  assert.equal(getAnalyticsBridgeConfig().enabled, false);
  assert.equal(isAnalyticsEnabled(), false);
  process.env.ANALYTICS_ENABLED = "false";
  assert.equal(isAnalyticsEnabled(), false);

  const disabledRes = await processClientAnalyticsIngest(
    new Request("https://riotous.store/api/analytics/track", {
      method: "POST",
      headers: { cookie: "riotous_cookie_consent=all", "user-agent": "Mozilla/5.0" },
      body: JSON.stringify({ events: [{ eventType: "page_viewed", pagePath: "/" }] }),
    }),
  );
  const disabledJson: any = await disabledRes.json();
  assert.equal(disabledJson.enabled, false);
  assert.equal(disabledJson.accepted, 0);
  console.log("✓ Emergency switch ANALYTICS_ENABLED defaults to false & skips cleanly");

  // 2. Wire in-memory Account 2 Worker transport for integration test
  process.env.ANALYTICS_ENABLED = "true";
  assert.equal(isAnalyticsEnabled(), true);

  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(fs.readFileSync("analytics-worker/migrations/0001_analytics_schema.sql", "utf8"));
  const workerEnv: AnalyticsEnv = {
    ANALYTICS_DB: createSqliteD1(sqlite),
    ANALYTICS_SECRET: secret,
  };

  let forwardedCalls = 0;
  setAnalyticsTransportForTest(async (input, init) => {
    forwardedCalls += 1;
    const req = new Request(String(input), init);
    return worker.fetch(req, workerEnv, { waitUntil() {}, passThroughOnException() {} } as any);
  });

  // 3. Consent rejection & bot & admin exclusions
  const noConsent = await processClientAnalyticsIngest(
    new Request("https://riotous.store/api/analytics/track", {
      method: "POST",
      headers: { cookie: "riotous_cookie_consent=essential", "user-agent": "Mozilla/5.0" },
      body: JSON.stringify({ events: [{ eventType: "page_viewed", pagePath: "/" }] }),
    }),
  );
  assert.equal(((await noConsent.json()) as any).accepted, 0);

  assert.equal(isIdentifiableBot("Googlebot/2.1 (+http://www.google.com/bot.html)"), true);
  const botReq = await processClientAnalyticsIngest(
    new Request("https://riotous.store/api/analytics/track", {
      method: "POST",
      headers: { cookie: "riotous_cookie_consent=all", "user-agent": "curl/8.4.0" },
      body: JSON.stringify({ events: [{ eventType: "page_viewed", pagePath: "/" }] }),
    }),
  );
  assert.equal(((await botReq.json()) as any).reason, "bot_excluded");

  const adminToken = signToken("usr_admin_1", "admin@riotous.store", "admin", "Admin User");
  const adminBrowse = await processClientAnalyticsIngest(
    new Request("https://riotous.store/api/analytics/track", {
      method: "POST",
      headers: {
        cookie: `riotous_cookie_consent=all; riotous_session=${encodeURIComponent(adminToken)}`,
        "user-agent": "Mozilla/5.0 Chrome/128.0.0.0",
      },
      body: JSON.stringify({ events: [{ eventType: "page_viewed", pagePath: "/shop" }] }),
    }),
  );
  assert.equal(((await adminBrowse.json()) as any).reason, "admin_excluded");
  assert.equal(forwardedCalls, 0, "Zero events forwarded for non-consented/bot/admin traffic");
  console.log("✓ Consent gate, bot exclusion, and admin activity exclusion passed");

  // 4. Consented guest + verified customer HMAC transmission (never leaks email or raw IP)
  const custToken = signToken("usr_cust_99", "shopper@example.com", "customer", "Test Shopper");
  const expectedCustRef = await derivePseudonymousCustomerRef("usr_cust_99");
  assert.ok(!expectedCustRef.includes("usr_cust_99") && !expectedCustRef.includes("shopper"));

  const custIngest = await processClientAnalyticsIngest(
    new Request("https://riotous.store/api/analytics/track", {
      method: "POST",
      headers: {
        cookie: `riotous_cookie_consent=all; riotous_session=${encodeURIComponent(custToken)}; riotous_vid=v_shopper1; riotous_sid=s_shopper1`,
        "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/128.0 Mobile",
        "x-forwarded-for": "203.0.113.55",
      },
      body: JSON.stringify({
        events: [
          {
            eventId: "e_cust_1",
            sessionId: "s_shopper1",
            visitorId: "v_shopper1",
            customerRef: "SPOOFED_USER", // MUST be overwritten by server-verified session token!
            eventType: "product_viewed",
            pagePath: "/product/acid-tee?secret_param=abc",
            productId: "p_acid",
            productTitle: "Acid Wash Tee",
            referrerHost: "instagram.com",
          },
          {
            eventId: "e_spoof_pur",
            sessionId: "s_shopper1",
            visitorId: "v_shopper1",
            eventType: "purchase_completed", // Browser purchase_completed MUST be stripped by Account 1 ingest!
            purchaseValue: 5000,
          },
        ],
      }),
    }),
  );
  const custIngestJson: any = await custIngest.json();
  assert.equal(custIngestJson.accepted, 1);

  // Wait a microtask tick for runAnalyticsInBackground promise to resolve into SQLite
  await new Promise((r) => setTimeout(r, 30));

  const sessRow = sqlite
    .prepare("SELECT customer_ref, device_type, traffic_source, has_purchased FROM visitor_sessions WHERE session_id = ?")
    .get("s_shopper1") as any;
  assert.equal(sessRow.customer_ref, expectedCustRef);
  assert.equal(sessRow.device_type, "mobile");
  assert.equal(sessRow.traffic_source, "Instagram");
  assert.equal(sessRow.has_purchased, 0);

  // 5. Verified server-side purchase event completes attribution
  await emitVerifiedServerPurchaseEvent({
    orderId: "ord_live_555",
    userId: "usr_cust_99",
    totalAmount: 1677.6,
    paymentMethod: "Online Payment (Razorpay)",
    couponCode: "RIO20",
    couponDiscount: 419.4,
    items: [{ productId: "p_acid", productName: "Acid Wash Tee", quantity: 1, price: 1677.6 }],
    request: new Request("https://riotous.store/checkout", {
      headers: {
        cookie: "riotous_cookie_consent=all; riotous_vid=v_shopper1; riotous_sid=s_shopper1",
        "user-agent": "Mozilla/5.0 Chrome/128.0 Mobile",
      },
    }),
  });

  const ovRes = await signedAnalyticsRequest<any>({
    method: "GET",
    pathWithQuery: "/v1/reports/overview?range=today",
  });
  assert.equal(ovRes.ok, true);
  if (ovRes.ok) {
    assert.equal(ovRes.data.summary.attributedRevenueInr, 1677.6);
  }
  console.log("✓ Signed HMAC server bridge, pseudonymous customer ref & verified purchase attribution passed");

  // 6. Consent withdrawal & privacy erasure clears Analytics D1 records cleanly
  const eraseRes = await processVisitorSelfErase(
    new Request("https://riotous.store/api/analytics/privacy", {
      method: "POST",
      headers: { cookie: `riotous_vid=v_shopper1; riotous_session=${encodeURIComponent(custToken)}` },
    }),
  );
  assert.equal(eraseRes.status, 200);
  const remaining = sqlite.prepare("SELECT COUNT(*) AS cnt FROM visitor_sessions").get() as any;
  assert.equal(Number(remaining.cnt), 0);

  // 7. Analytics Worker outage resilience: never throws unhandled exception on ingest/checkout/reports
  setAnalyticsTransportForTest(async () => {
    throw new Error("Simulated Account 2 Worker outage");
  });
  await emitVerifiedServerPurchaseEvent({
    orderId: "ord_outage_test",
    userId: "usr_cust_99",
    totalAmount: 699,
    paymentMethod: "COD",
    items: [{ productId: "p1", productName: "Tee", quantity: 1, price: 699 }],
    request: new Request("https://riotous.store/checkout", {
      headers: { cookie: "riotous_cookie_consent=all; riotous_vid=v1; riotous_sid=s1" },
    }),
  });
  const outageReport = await signedAnalyticsRequest({
    method: "GET",
    pathWithQuery: "/v1/reports/overview?range=today",
  });
  assert.equal(outageReport.ok, false);
  if (!outageReport.ok) {
    assert.equal(outageReport.code, "ANALYTICS_UNREACHABLE");
  }

  // Ensure canonical message helper stays aligned across both projects
  const canonA = await buildCanonicalSignatureMessage({
    timestamp: "1700000000",
    requestId: "req_test_1234",
    method: "GET",
    pathWithQuery: "/v1/reports/overview?range=today",
    rawBody: "",
  });
  const sigA = await hmacSha256Hex(secret, canonA);
  assert.equal(sigA.length, 64);

  assert.equal(hasStaffPermission("customer", null, "analytics", "view"), false);
  assert.equal(hasStaffPermission("admin", null, "analytics", "view"), true);
  await assert.rejects(
    () => assertAdmin({ userId: "usr_cust_99", user: { email: "shopper@example.com", role: "customer" }, isAdmin: false }, "analytics", "view"),
    /Forbidden|Unauthorized|denied/i,
    "Non-admin customer MUST be blocked from admin analytics endpoints",
  );
  console.log("✓ Unauthorized customer blocked from analytics dashboard endpoints");

  // 7. Regression tests for waitUntil, mobile bot false-positives, sendBeacon & Admin Synthetic Test Event
  assert.equal(
    isIdentifiableBot("Mozilla/5.0 (Linux; Android 13; CUBOT P80) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36"),
    false,
    "Mobile devices containing 'bot' substring in model name must NOT be excluded",
  );
  assert.equal(
    isIdentifiableBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1"),
    false,
  );

  // Re-wire mock transport & simulate Cloudflare/Nitro request-scoped waitUntil
  setAnalyticsTransportForTest(async (input, init) => {
    forwardedCalls += 1;
    const req = new Request(String(input), init);
    return worker.fetch(req, workerEnv, { waitUntil() {}, passThroughOnException() {} } as any);
  });

  const trackedWaitUntilPromises: Promise<unknown>[] = [];
  const nitroStyleReq = new Request("https://riotous.store/api/analytics/track", {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=UTF-8", // sendBeacon / fallback text/plain compatibility
      cookie: "riotous_cookie_consent=all; riotous_vid=vis_mobile_01; riotous_sid=sess_mobile_01",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36",
    },
    body: JSON.stringify({
      events: [
        {
          eventId: "evt_mobile_beacon_1",
          sessionId: "sess_mobile_01",
          visitorId: "vis_mobile_01",
          eventType: "page_viewed",
          pagePath: "/product/vintage-tee",
        },
      ],
    }),
  }) as any;
  nitroStyleReq.runtime = {
    cloudflare: {
      context: {
        waitUntil(p: Promise<unknown>) {
          trackedWaitUntilPromises.push(p);
        },
      },
    },
  };

  const mobileIngestRes = await processClientAnalyticsIngest(nitroStyleReq);
  assert.equal(mobileIngestRes.status, 202);
  assert.equal(trackedWaitUntilPromises.length, 1, "Request waitUntil MUST be invoked for Cloudflare background flush");
  await Promise.all(trackedWaitUntilPromises);

  const insertedMobileRow = sqlite
    .prepare("SELECT event_id, page_path FROM visitor_events WHERE event_id = ?")
    .get("evt_mobile_beacon_1") as any;
  assert.equal(insertedMobileRow?.event_id, "evt_mobile_beacon_1");
  assert.equal(insertedMobileRow?.page_path, "/product/vintage-tee");
  const insertedSessionRow = sqlite
    .prepare("SELECT session_id, device_type FROM visitor_sessions WHERE session_id = ?")
    .get("sess_mobile_01") as any;
  assert.equal(insertedSessionRow?.session_id, "sess_mobile_01");
  assert.equal(insertedSessionRow?.device_type, "mobile");

  // Unauthenticated caller cannot invoke diagnostic mode
  const unauthDiag = await processClientAnalyticsIngest(
    new Request("https://riotous.store/api/analytics/track", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-analytics-diagnostic": "1" },
      body: JSON.stringify({ diagnostic: true, events: [{ eventId: "diag_bad", eventType: "diagnostic_test" }] }),
    }),
  );
  assert.equal(unauthDiag.status, 401);

  // Admin caller CAN run synthetic test event without inflating real session count
  const beforeSynthCount = (sqlite.prepare("SELECT COUNT(*) AS c FROM visitor_sessions").get() as any).c;
  const adminDiagRes = await processClientAnalyticsIngest(
    new Request("https://riotous.store/api/analytics/track", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-analytics-diagnostic": "1",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ diagnostic: true, events: [{ eventId: "diag_admin_chk_1", eventType: "diagnostic_test" }] }),
    }),
  );
  assert.equal(adminDiagRes.status, 200);
  const adminDiagJson: any = await adminDiagRes.json();
  assert.equal(adminDiagJson.ok, true);
  assert.equal(adminDiagJson.analyticsResult?.verifiedDbWrite, true);
  const afterSynthCount = (sqlite.prepare("SELECT COUNT(*) AS c FROM visitor_sessions").get() as any).c;
  assert.equal(afterSynthCount, beforeSynthCount, "Admin diagnostic event must not inflate genuine visitor sessions");

  const mainDiag = getMainWorkerAnalyticsDiagnostics(nitroStyleReq);
  assert.equal(mainDiag.executionCtxAvailable, true);
  assert.ok(mainDiag.waitUntilAttachedCount >= 1);
  assert.ok(mainDiag.lastSuccessfulForwardAt);
  assert.equal(typeof serverEntry.fetch, "function");
  console.log("✓ Nitro ctx.waitUntil propagation, mobile UA check, sendBeacon & Admin synthetic test passed");

  setAnalyticsTransportForTest(null);
  console.log("✓ Privacy erasure & Analytics Worker outage isolation passed");
  console.log("\nALL ACCOUNT 1 VISITOR ANALYTICS BRIDGE TESTS PASSED.");
}

main().catch((err) => {
  console.error("Bridge test suite failed:", err);
  process.exit(1);
});
