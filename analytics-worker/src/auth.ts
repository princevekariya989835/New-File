import type { AnalyticsEnv } from "./database";

const encoder = new TextEncoder();

export const MAX_BODY_BYTES = 128 * 1024; // 128 KB hard cap
const MAX_CLOCK_SKEW_SEC = 300; // 5-minute replay window
const RATE_LIMIT_WINDOW_SEC = 60;
const RATE_LIMIT_MAX_INGEST_HITS = 600;
const RATE_LIMIT_MAX_REPORT_HITS = 240;

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  const bytes = new Uint8Array(digest);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  const bytes = new Uint8Array(sig);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const normA = a.toLowerCase().trim();
  const normB = b.toLowerCase().trim();
  if (normA.length === 0 || normA.length !== normB.length) return false;
  let diff = 0;
  for (let i = 0; i < normA.length; i++) {
    diff |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return diff === 0;
}

export async function buildCanonicalSignatureMessage(params: {
  timestamp: string;
  requestId: string;
  method: string;
  pathWithQuery: string;
  rawBody: string;
}): Promise<string> {
  const bodyHash = await sha256Hex(params.rawBody);
  return `${params.timestamp}\n${params.requestId}\n${params.method.toUpperCase()}\n${params.pathWithQuery}\n${bodyHash}`;
}

export type AuthCheckResult =
  | { ok: true; requestId: string; timestampSec: number }
  | { ok: false; status: number; code: string; message: string; retryAfter?: number };

export async function verifySignedAnalyticsRequest(params: {
  request: Request;
  rawBody: string;
  env: AnalyticsEnv;
  bucket: "ingest" | "report" | "privacy";
}): Promise<AuthCheckResult> {
  const { request, rawBody, env, bucket } = params;

  if (!env.ANALYTICS_SECRET || env.ANALYTICS_SECRET.length < 16) {
    return {
      ok: false,
      status: 503,
      code: "ANALYTICS_SECRET_UNCONFIGURED",
      message: "Analytics shared secret is not configured.",
    };
  }

  if (encoder.encode(rawBody).length > MAX_BODY_BYTES) {
    return {
      ok: false,
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      message: "Analytics request exceeds 128 KB limit.",
    };
  }

  const tsRaw = request.headers.get("x-analytics-timestamp")?.trim() || "";
  const requestId = request.headers.get("x-analytics-request-id")?.trim() || "";
  const providedSig = request.headers.get("x-analytics-signature")?.trim() || "";

  if (!tsRaw || !requestId || !providedSig) {
    return {
      ok: false,
      status: 401,
      code: "MISSING_SIGNATURE_HEADERS",
      message: "Missing required HMAC authentication headers.",
    };
  }

  if (!/^[a-zA-Z0-9_-]{12,128}$/.test(requestId)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_REQUEST_ID",
      message: "Invalid request identifier format.",
    };
  }

  const tsNum = Number(tsRaw);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > MAX_CLOCK_SKEW_SEC) {
    return {
      ok: false,
      status: 401,
      code: "SIGNATURE_EXPIRED",
      message: "Signed request timestamp is expired or invalid.",
    };
  }

  const url = new URL(request.url);
  const pathWithQuery = `${url.pathname}${url.search}`;
  const canonical = await buildCanonicalSignatureMessage({
    timestamp: tsRaw,
    requestId,
    method: request.method,
    pathWithQuery,
    rawBody,
  });

  const expectedSig = await hmacSha256Hex(env.ANALYTICS_SECRET, canonical);
  if (!timingSafeHexEqual(expectedSig, providedSig)) {
    return {
      ok: false,
      status: 401,
      code: "INVALID_SIGNATURE",
      message: "HMAC signature verification failed.",
    };
  }

  // Sliding-minute D1 rate limit check per bucket
  const limit = bucket === "ingest" ? RATE_LIMIT_MAX_INGEST_HITS : RATE_LIMIT_MAX_REPORT_HITS;
  const windowSlot = Math.floor(nowSec / RATE_LIMIT_WINDOW_SEC);
  const bucketKey = `${bucket}:${windowSlot}`;

  try {
    const rateRow = await env.ANALYTICS_DB.prepare(
      `INSERT INTO analytics_rate_limits (bucket_key, window_start, hits)
       VALUES (?, ?, 1)
       ON CONFLICT (bucket_key) DO UPDATE SET hits = analytics_rate_limits.hits + 1
       RETURNING hits`,
    )
      .bind(bucketKey, windowSlot * RATE_LIMIT_WINDOW_SEC)
      .first<{ hits: number }>();

    if (rateRow && Number(rateRow.hits) > limit) {
      return {
        ok: false,
        status: 429,
        code: "RATE_LIMIT_EXCEEDED",
        message: "Analytics rate limit exceeded.",
        retryAfter: RATE_LIMIT_WINDOW_SEC,
      };
    }
  } catch {
    /* keep operational if rate counter table is migrating */
  }

  // Replay protection: every unique request_id may only be accepted once inside the TTL window
  const nonceExpiry = nowSec + MAX_CLOCK_SKEW_SEC * 2;
  try {
    const inserted = await env.ANALYTICS_DB.prepare(
      `INSERT INTO analytics_replay_nonces (request_id, expires_at)
       VALUES (?, ?)
       ON CONFLICT (request_id) DO NOTHING
       RETURNING request_id`,
    )
      .bind(requestId, nonceExpiry)
      .first<{ request_id: string }>();

    if (!inserted) {
      return {
        ok: false,
        status: 409,
        code: "REPLAY_DETECTED",
        message: "Duplicate request ID rejected (replay protection).",
      };
    }
  } catch (err: any) {
    if (String(err?.message || "").toLowerCase().includes("unique")) {
      return {
        ok: false,
        status: 409,
        code: "REPLAY_DETECTED",
        message: "Duplicate request ID rejected (replay protection).",
      };
    }
  }

  return { ok: true, requestId, timestampSec: tsNum };
}
