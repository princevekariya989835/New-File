-- Migration 0014: Ensure complete System & Store Settings schema + safe default row
-- Ensures base store_settings exists (matching 0001_initial_d1_schema.sql) and adds
-- GST/Tax, Invoicing, Signatory, and catalog tombstone columns expected by /admin/settings.

CREATE TABLE IF NOT EXISTS store_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  store_name TEXT NOT NULL DEFAULT 'RIOTOUS',
  store_logo TEXT DEFAULT '',
  store_email TEXT NOT NULL DEFAULT 'support@riotous.store',
  store_phone TEXT NOT NULL DEFAULT '+91 90998 66791',
  store_address TEXT DEFAULT 'Plot 42, Streetwear District, Surat, Gujarat 395006, India',
  business_gstin TEXT DEFAULT '24AAAAA0000A1Z5',
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  currency_code TEXT NOT NULL DEFAULT 'INR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  date_format TEXT NOT NULL DEFAULT 'DD/MM/YYYY',
  time_format TEXT NOT NULL DEFAULT '12h',
  country TEXT NOT NULL DEFAULT 'India',
  language TEXT NOT NULL DEFAULT 'en',
  maintenance_mode INTEGER NOT NULL DEFAULT 0,
  maintenance_message TEXT DEFAULT 'We are currently updating the store. Please check back shortly.',
  order_notifications INTEGER NOT NULL DEFAULT 1,
  low_stock_notifications INTEGER NOT NULL DEFAULT 1,
  return_notifications INTEGER NOT NULL DEFAULT 1,
  review_notifications INTEGER NOT NULL DEFAULT 1,
  payment_notifications INTEGER NOT NULL DEFAULT 1,
  shipping_notifications INTEGER NOT NULL DEFAULT 1,
  notification_email TEXT DEFAULT 'support@riotous.store',
  appearance_theme TEXT NOT NULL DEFAULT 'dark',
  free_shipping_threshold REAL NOT NULL DEFAULT 1499,
  standard_shipping_charge REAL NOT NULL DEFAULT 99,
  express_shipping_charge REAL NOT NULL DEFAULT 199,
  cod_enabled INTEGER NOT NULL DEFAULT 1,
  cod_extra_charge REAL NOT NULL DEFAULT 0,
  upi_enabled INTEGER NOT NULL DEFAULT 1,
  card_enabled INTEGER NOT NULL DEFAULT 1,
  netbanking_enabled INTEGER NOT NULL DEFAULT 1,
  wallet_enabled INTEGER NOT NULL DEFAULT 1,
  initial_catalog_seeded INTEGER DEFAULT 0,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_by TEXT DEFAULT 'Admin'
);

ALTER TABLE store_settings ADD COLUMN legal_business_name TEXT DEFAULT 'RIOTOUS Brandworks';
ALTER TABLE store_settings ADD COLUMN seller_pan TEXT DEFAULT '';
ALTER TABLE store_settings ADD COLUMN seller_state TEXT DEFAULT 'Gujarat';
ALTER TABLE store_settings ADD COLUMN seller_state_code TEXT DEFAULT '24';
ALTER TABLE store_settings ADD COLUMN seller_pincode TEXT DEFAULT '395006';
ALTER TABLE store_settings ADD COLUMN is_gst_registered INTEGER NOT NULL DEFAULT 0;
ALTER TABLE store_settings ADD COLUMN default_hsn_code TEXT DEFAULT '6109';
ALTER TABLE store_settings ADD COLUMN default_gst_rate REAL NOT NULL DEFAULT 5;
ALTER TABLE store_settings ADD COLUMN authorized_signatory_name TEXT DEFAULT 'Authorized Signatory';
ALTER TABLE store_settings ADD COLUMN invoice_prefix TEXT DEFAULT 'RIO';
ALTER TABLE store_settings ADD COLUMN invoice_notes TEXT DEFAULT '1. Goods once sold are eligible for return/exchange within 7 days as per RIOTOUS policy.
2. Subject to Surat jurisdiction.';
ALTER TABLE store_settings ADD COLUMN deleted_product_ids TEXT DEFAULT '[]';

-- Idempotent seed row so GET /admin/settings never fails on fresh DB
INSERT INTO store_settings (
  id, store_name, store_email, store_phone, store_address, business_gstin,
  currency_symbol, currency_code, timezone, date_format, time_format, country, language,
  maintenance_mode, maintenance_message, order_notifications, low_stock_notifications,
  return_notifications, review_notifications, payment_notifications, shipping_notifications,
  notification_email, appearance_theme, free_shipping_threshold, standard_shipping_charge,
  express_shipping_charge, cod_enabled, cod_extra_charge, upi_enabled, card_enabled,
  netbanking_enabled, wallet_enabled, legal_business_name, seller_pan, seller_state,
  seller_state_code, seller_pincode, is_gst_registered, default_hsn_code, default_gst_rate,
  authorized_signatory_name, invoice_prefix, invoice_notes, deleted_product_ids, updated_by
) VALUES (
  'default', 'RIOTOUS', 'support@riotous.store', '+91 90998 66791',
  'Plot 42, Streetwear District, Surat, Gujarat 395006, India', '24AAAAA0000A1Z5',
  '₹', 'INR', 'Asia/Kolkata', 'DD/MM/YYYY', '12h', 'India', 'en',
  0, 'We are currently updating the store. Please check back shortly.',
  1, 1, 1, 1, 1, 1,
  'support@riotous.store', 'dark', 1499, 99, 199, 1, 0, 1, 1, 1, 1,
  'RIOTOUS Brandworks', '', 'Gujarat', '24', '395006', 0, '6109', 5,
  'Authorized Signatory', 'RIO',
  '1. Goods once sold are eligible for return/exchange within 7 days as per RIOTOUS policy.
2. Subject to Surat jurisdiction.',
  '[]', 'System'
)
ON CONFLICT (id) DO NOTHING;
