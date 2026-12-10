-- Add first_order_only and show_to_shoppers columns for shopper-facing coupon discovery & private codes
ALTER TABLE coupons ADD COLUMN first_order_only INTEGER NOT NULL DEFAULT 0;
ALTER TABLE coupons ADD COLUMN show_to_shoppers INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_coupons_public_active
  ON coupons (is_active, show_to_shoppers, deleted_at);
