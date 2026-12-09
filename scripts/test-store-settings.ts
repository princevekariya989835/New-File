import assert from "node:assert/strict";
import fs from "node:fs";
import {
  ensureDbSchema,
  ensureStoreSettingsSchema,
  getDatabaseEngineName,
  getD1Binding,
  getSql,
  isD1Active,
  setCloudflareEnv,
} from "../src/lib/db";
import {
  DEFAULT_STORE_SETTINGS,
  invalidateStoreSettingsCache,
} from "../src/lib/admin-settings.functions";

async function main() {
  console.log("Running System & Store Settings end-to-end verification suite...");

  // 1. Validate migration 0014 SQL structure & idempotency
  const migrationSql = fs.readFileSync("migrations/0014_store_settings_complete.sql", "utf8");
  for (const col of [
    "legal_business_name",
    "seller_pan",
    "seller_state",
    "seller_state_code",
    "seller_pincode",
    "is_gst_registered",
    "default_hsn_code",
    "default_gst_rate",
    "authorized_signatory_name",
    "invoice_prefix",
    "invoice_notes",
    "deleted_product_ids",
  ]) {
    assert.ok(migrationSql.includes(col), `Migration 0014 must include column ${col}`);
  }
  assert.ok(
    migrationSql.includes("CREATE TABLE IF NOT EXISTS store_settings"),
    "Migration 0014 must ensure base table exists",
  );
  assert.ok(
    migrationSql.includes("ON CONFLICT (id) DO NOTHING"),
    "Migration 0014 must idempotently seed default settings row",
  );

  // 2. Verify Cloudflare Worker Env binding resolution
  const fakeD1 = {
    prepare: () => ({
      bind: () => fakeD1.prepare(),
      all: async () => ({ results: [{ id: "default" }], success: true, meta: {} }),
      first: async () => ({ id: "default" }),
      run: async () => ({ results: [], success: true, meta: {} }),
      raw: async () => [],
    }),
    batch: async () => [],
    exec: async () => ({ count: 0, duration: 0 }),
  };
  setCloudflareEnv({ DB: fakeD1 });
  assert.equal(isD1Active(), true, "isD1Active() must detect bound DB from Cloudflare Env");
  assert.ok(getD1Binding() === fakeD1, "getD1Binding() must resolve DB binding");
  assert.equal(getDatabaseEngineName(), "Cloudflare D1 (riotous-db)");
  // Restore clean local mock env for mock SQL tests
  setCloudflareEnv({});
  delete (globalThis as any).DB;
  delete (globalThis as any).__cf_env__;
  delete (globalThis as any).env;

  // 3. Verify schema auto-creation + safe seeding + UPSERT persistence + D1 integer boolean mapping
  await ensureDbSchema();
  await ensureStoreSettingsSchema();
  const sql = getSql();

  const initialRows = await sql`SELECT * FROM store_settings WHERE id = 'default' LIMIT 1`;
  assert.equal(initialRows.length, 1, "store_settings must contain seeded 'default' row");
  assert.equal(initialRows[0].store_name, "RIOTOUS");
  assert.equal(initialRows[0].currency_code, "INR");

  // Simulate full Admin Save via UPSERT with custom GST, shipping, and disabled COD (0)
  await sql`
    INSERT INTO store_settings (
      id, store_name, store_email, store_phone, store_address, business_gstin,
      currency_symbol, currency_code, timezone, date_format, time_format, country, language,
      maintenance_mode, maintenance_message, order_notifications, low_stock_notifications,
      return_notifications, review_notifications, payment_notifications, shipping_notifications,
      notification_email, appearance_theme, free_shipping_threshold, standard_shipping_charge,
      express_shipping_charge, cod_enabled, cod_extra_charge, upi_enabled, card_enabled,
      netbanking_enabled, wallet_enabled, legal_business_name, seller_pan, seller_state,
      seller_state_code, seller_pincode, is_gst_registered, default_hsn_code, default_gst_rate,
      authorized_signatory_name, invoice_prefix, invoice_notes, updated_at, updated_by
    ) VALUES (
      'default', 'RIOTOUS STUDIO', 'care@riotous.store', '+91 90998 66791',
      'Plot 42, Surat, Gujarat', '24ABCDE1234F1Z5',
      '₹', 'INR', 'Asia/Kolkata', 'DD/MM/YYYY', '12h', 'India', 'en',
      1, 'Scheduled drop maintenance', 1, 0,
      1, 1, 1, 1,
      'alerts@riotous.store', 'dark', 1999, 79,
      149, 0, 25, 1, 1,
      1, 1, 'RIOTOUS APPAREL LLP', 'ABCDE1234F', 'Gujarat',
      '24', '395006', 1, '6109', 5,
      'Director - RIOTOUS', 'RIOX', 'Custom declaration note', NOW(), 'TestAdmin'
    )
    ON CONFLICT (id) DO UPDATE SET
      store_name = EXCLUDED.store_name,
      maintenance_mode = EXCLUDED.maintenance_mode,
      cod_enabled = EXCLUDED.cod_enabled,
      legal_business_name = EXCLUDED.legal_business_name,
      is_gst_registered = EXCLUDED.is_gst_registered,
      default_gst_rate = EXCLUDED.default_gst_rate,
      invoice_prefix = EXCLUDED.invoice_prefix,
      updated_at = NOW(),
      updated_by = EXCLUDED.updated_by
  `;

  invalidateStoreSettingsCache();
  const persistedRows = await sql`SELECT * FROM store_settings WHERE id = 'default' LIMIT 1`;
  assert.equal(persistedRows.length, 1);
  const saved = persistedRows[0];
  assert.equal(saved.store_name, "RIOTOUS STUDIO");
  assert.equal(saved.legal_business_name, "RIOTOUS APPAREL LLP");
  assert.equal(saved.seller_pan, "ABCDE1234F");
  assert.equal(saved.invoice_prefix, "RIOX");
  assert.equal(saved.is_gst_registered, 1);
  assert.equal(saved.cod_enabled, 0, "D1 integer 0 for disabled COD must persist");
  assert.equal(saved.low_stock_notifications, 0, "D1 integer 0 for notification toggle must persist");
  assert.equal(saved.maintenance_mode, 1);
  assert.equal(saved.free_shipping_threshold, 1999);
  assert.equal(saved.standard_shipping_charge, 79);

  // 4. Verify maintenance toggle UPDATE preserves other settings
  await sql`
    UPDATE store_settings
    SET maintenance_mode = 0, updated_at = NOW(), updated_by = 'TestSuperAdmin'
    WHERE id = 'default'
  `;
  const afterMaint = await sql`SELECT * FROM store_settings WHERE id = 'default' LIMIT 1`;
  assert.equal(afterMaint[0].maintenance_mode, 0);
  assert.equal(afterMaint[0].store_name, "RIOTOUS STUDIO");

  // 5. Verify email_logs query uses valid schema columns
  await sql`
    INSERT INTO email_logs (
      id, user_id, order_id, email_type, recipient, sender, status, provider, provider_message_id, error_message, created_at, sent_at
    ) VALUES (
      'eml_test_1', 'usr_admin_default', null, 'ADMIN_TEST', 'admin@riotous.store', 'order@riotous.store',
      'sent', 'brevo', 'msg_123', null, '2026-12-08T10:00:00.000Z', '2026-12-08T10:00:01.000Z'
    )
  `;
  const emailLogs = await sql`
    SELECT id, email_type, recipient, sender, status, provider_message_id, error_message, created_at, sent_at
    FROM email_logs
    ORDER BY created_at DESC
    LIMIT 50
  `;
  assert.ok(emailLogs.length >= 1, "email_logs SELECT must succeed using real schema columns");
  assert.equal(emailLogs[0].email_type, "ADMIN_TEST");
  assert.equal(emailLogs[0].recipient, "admin@riotous.store");

  assert.equal(DEFAULT_STORE_SETTINGS.defaultGstRate, 5);
  assert.equal(DEFAULT_STORE_SETTINGS.currencyCode, "INR");

  console.log("ALL SYSTEM & STORE SETTINGS TESTS PASSED!");
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
