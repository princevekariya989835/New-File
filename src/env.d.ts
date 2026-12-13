/// <reference types="vite/client" />

export interface D1Meta {
  duration?: number;
  rows_read?: number;
  rows_written?: number;
  changes?: number;
  last_row_id?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: D1Meta;
  error?: string;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  raw<T = unknown[]>(): Promise<T[]>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

export interface WorkerFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

/**
 * Cloudflare Worker runtime environment bindings (mirrors wrangler.json).
 */
export interface Env {
  DB?: D1Database;
  ASSETS?: WorkerFetcher;
  DATABASE_URL?: string;
  AUTH_SECRET?: string;
  SITE_URL?: string;
  ANALYTICS_API_URL?: string;
  ANALYTICS_SECRET?: string;
  ANALYTICS_ENABLED?: string;
  EMAIL_FROM?: string;
  EMAIL_MODE?: string;
  BREVO_API_KEY?: string;
  ADMIN_NOTIFICATION_EMAIL?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  ZIPPYY_BASE_URL?: string;
  ZIPPYY_EMAIL?: string;
  ZIPPYY_PASSWORD?: string;
  ZIPPYY_PICKUP_PINCODE?: string;
  ZIPPYY_LOCATION_ID?: string;
  ZIPPYY_DEFAULT_WAREHOUSE_ID?: string;
  ZIPPYY_WEBHOOK_URL?: string;
  ZIPPYY_WEBHOOK_SECRET?: string;
  ZIPPYY_SANDBOX_MODE?: string;
  [key: string]: unknown;
}
