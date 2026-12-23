import { AsyncLocalStorage } from "node:async_hooks";
import { neon } from "@neondatabase/serverless";
import { FALLBACK_PRODUCTS } from "./fallback-products";
import { INITIAL_PRODUCT_REVIEWS } from "./reviews-seed";

let _schemaInitialized = false;
let _cfEnv: any = null;
let _cfCtx: { waitUntil?: (p: Promise<unknown>) => void } | null = null;

type CloudflareRequestStore = {
  env: any;
  ctx: { waitUntil?: (p: Promise<unknown>) => void } | null;
};

const _cloudflareRequestStorage = new AsyncLocalStorage<CloudflareRequestStore>();

/**
 * Binds Cloudflare Workers env and execution context strictly to the active async request scope.
 * Prevents request-scoped bindings and D1 I/O from leaking across concurrent Worker requests.
 */
export function runWithCloudflareContext<T>(
  env: unknown,
  ctx: unknown,
  fn: () => Promise<T>,
): Promise<T> {
  const normalizedCtx =
    ctx && typeof ctx === "object" && typeof (ctx as any).waitUntil === "function"
      ? (ctx as { waitUntil: (p: Promise<unknown>) => void })
      : null;
  const store: CloudflareRequestStore = {
    env: env && typeof env === "object" ? env : null,
    ctx: normalizedCtx,
  };
  if (typeof process !== "undefined" && process.env && store.env) {
    for (const [k, v] of Object.entries(store.env)) {
      if (typeof v === "string" && (!process.env[k] || process.env[k] === "")) {
        process.env[k] = v;
      }
    }
  }
  return _cloudflareRequestStorage.run(store, fn);
}

export function setCloudflareExecutionCtx(ctx: unknown) {
  if (ctx && typeof ctx === "object" && typeof (ctx as any).waitUntil === "function") {
    const activeStore = _cloudflareRequestStorage.getStore();
    if (activeStore) {
      activeStore.ctx = ctx as { waitUntil: (p: Promise<unknown>) => void };
      return;
    }
    _cfCtx = ctx as { waitUntil: (p: Promise<unknown>) => void };
    if (typeof globalThis !== "undefined") {
      (globalThis as any).__cf_ctx__ = _cfCtx;
    }
  }
}

export function getCloudflareExecutionCtx(): { waitUntil?: (p: Promise<unknown>) => void } | null {
  const activeStore = _cloudflareRequestStorage.getStore();
  if (activeStore) {
    return activeStore.ctx;
  }
  if (_cfCtx) return _cfCtx;
  if (typeof globalThis !== "undefined" && (globalThis as any).__cf_ctx__) {
    return (globalThis as any).__cf_ctx__;
  }
  return null;
}

// Allow server.ts or Cloudflare runtime to inject env bindings outside AsyncLocalStorage fallback
export function setCloudflareEnv(env: any) {
  if (env && typeof env === "object") {
    const activeStore = _cloudflareRequestStorage.getStore();
    if (activeStore) {
      activeStore.env = env;
      return;
    }
    _cfEnv = env;
    if (typeof globalThis !== "undefined") {
      const g = globalThis as any;
      g.__cf_env__ = env;
      g.env = env;
      if (env.DB) {
        g.DB = env.DB;
      }
    }
    if (typeof process !== "undefined" && process.env) {
      for (const [k, v] of Object.entries(env)) {
        if (typeof v === "string" && (!process.env[k] || process.env[k] === "")) {
          process.env[k] = v;
        }
      }
    }
  }
}

export function getCloudflareEnv(): any {
  const activeStore = _cloudflareRequestStorage.getStore();
  if (activeStore?.env) {
    return activeStore.env;
  }
  if (_cfEnv) return _cfEnv;
  if (typeof globalThis !== "undefined") {
    const g = globalThis as any;
    if (g.__cf_env__) return g.__cf_env__;
    if (g.__env__) return g.__env__;
    if (g.__cloudflare__?.env) return g.__cloudflare__.env;
    if (g.env) return g.env;
    if (g.DB) return { DB: g.DB };
  }
  return null;
}

export function getD1Binding(): any {
  const env = getCloudflareEnv();
  if (env?.DB) return env.DB;
  if (typeof globalThis !== "undefined") {
    const g = globalThis as any;
    if (g.DB) return g.DB;
    if (g.__cf_env__?.DB) return g.__cf_env__.DB;
    if (g.__env__?.DB) return g.__env__.DB;
    if (g.__cloudflare__?.env?.DB) return g.__cloudflare__.env.DB;
  }
  return null;
}

export function isD1Active(): boolean {
  return Boolean(getD1Binding());
}

export function getDatabaseEngineName(): string {
  if (isD1Active()) return "Cloudflare D1 (riotous-db)";
  if (getDatabaseUrl()) return "Neon PostgreSQL";
  if (getLocalD1Token()) return "Cloudflare D1 (riotous-db via REST)";
  return "Local In-Memory Engine";
}

// In-memory database store for local dev when neither D1 nor DATABASE_URL is set
const _mockProducts: any[] = FALLBACK_PRODUCTS.map((p) => ({
  ...p,
  production_type: (p as any).production_type || (p as any).productionType || "dtf",
  images: [...p.images],
  sizes: [...p.sizes],
  colors: [...p.colors],
  tags: [...p.tags],
  color_variants: p.color_variants ? [...p.color_variants] : [],
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}));

let _mockVariants: any[] = FALLBACK_PRODUCTS.flatMap((p) =>
  (p.product_variants || []).map((v) => ({
    ...v,
    product_id: p.id,
    color_hex: v.color_hex || null,
    image_url: v.image_url || null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })),
);

const _mockProfiles: any[] = [
  {
    id: "usr_admin_default",
    email: "admin@riotous.store",
    password_hash: "d943405c9b0bde48dc8e01bdca39b7abeca89bb34f6b816679c7dbf4b60666f1",
    full_name: "RIOTOUS Admin",
    role: "Super Admin",
    status: "Active",
    permissions: {},
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "usr_admin_manager",
    email: "manager@riotous.store",
    password_hash: "dfd45f8f00eccb2c37b055d5f7c551c4593c2eb3a02090e651f077f796fbdf0f",
    full_name: "Store Manager",
    role: "Admin",
    status: "Active",
    permissions: {},
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "usr_demo_customer",
    email: "customer@example.com",
    password_hash: "f6455149509965b4fe7682593abc635d04f87d17a3662a12b4c64b823791cb14",
    full_name: "Demo Customer",
    role: "customer",
    status: "Active",
    permissions: {},
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

const _mockEmailOtps: any[] = [];
const _mockEmailLogs: any[] = [];
const _mockAuditLogs: any[] = [];
const _mockAmazonTemplates: any[] = [];

const _mockStoreSettings: Record<string, any> = {
  id: "default",
  store_name: "RIOTOUS",
  store_logo: "",
  store_email: "support@riotous.store",
  store_phone: "+91 90998 66791",
  store_address: "Plot 42, Streetwear District, Surat, Gujarat 395006, India",
  business_gstin: "24AAAAA0000A1Z5",
  currency_symbol: "₹",
  currency_code: "INR",
  timezone: "Asia/Kolkata",
  date_format: "DD/MM/YYYY",
  time_format: "12h",
  country: "India",
  language: "en",
  maintenance_mode: 0,
  maintenance_message: "We are currently updating the store. Please check back shortly.",
  order_notifications: 1,
  low_stock_notifications: 1,
  return_notifications: 1,
  review_notifications: 1,
  payment_notifications: 1,
  shipping_notifications: 1,
  notification_email: "support@riotous.store",
  appearance_theme: "dark",
  free_shipping_threshold: 1499,
  standard_shipping_charge: 99,
  express_shipping_charge: 199,
  cod_enabled: 1,
  cod_extra_charge: 0,
  upi_enabled: 1,
  card_enabled: 1,
  netbanking_enabled: 1,
  wallet_enabled: 1,
  legal_business_name: "RIOTOUS Brandworks",
  seller_pan: "",
  seller_state: "Gujarat",
  seller_state_code: "24",
  seller_pincode: "395006",
  is_gst_registered: 0,
  default_hsn_code: "6109",
  default_gst_rate: 5,
  authorized_signatory_name: "Authorized Signatory",
  invoice_prefix: "RIO",
  invoice_notes:
    "1. Goods once sold are eligible for return/exchange within 7 days as per RIOTOUS policy.\n2. Subject to Surat jurisdiction.",
  deleted_product_ids: "[]",
  initial_catalog_seeded: 1,
  updated_at: new Date().toISOString(),
  updated_by: "Admin",
};

const _mockCoupons: any[] = [
  {
    id: "cpn_riotous10",
    code: "RIOTOUS10",
    name: "Special Launch 10% Discount",
    description: "Get 10% off on all streetwear orders above ₹999",
    discount_type: "percentage",
    discount_value: 10,
    minimum_order_value: 999,
    maximum_discount: 500,
    usage_limit: 100,
    usage_per_customer: 1,
    used_count: 25,
    starts_at: "2026-01-01T00:00:00.000Z",
    expires_at: "2026-12-31T23:59:59.000Z",
    is_active: true,
    first_order_only: 0,
    show_to_shoppers: 1,
    show_on_product_page: 1,
    show_at_checkout: 1,
    show_in_cart: 1,
    highlight_best_offer: 1,
    display_priority: 10,
    department_scope: "both",
    minimum_quantity: 1,
    allow_stacking: 0,
    terms_and_conditions: "Valid on orders above ₹999. Max discount ₹500 per order.",
    ui_bg_color: "#F0FDF4",
    ui_border_color: "#16A34A",
    ui_text_color: "#14532D",
    ui_highlight_label: "BEST PRICE FOR YOU",
    ui_shine_enabled: 1,
    client_request_id: null,
    applies_to: "all",
    product_ids: [],
    category_names: [],
    excluded_product_ids: [],
    excluded_category_names: [],
    deleted_at: null,
    created_at: new Date(Date.now() - 30 * 86400000).toISOString(),
    updated_at: new Date().toISOString(),
    created_by: "Admin",
  },
  {
    id: "cpn_riotous20",
    code: "RIOTOUS20",
    name: "Buy 3 Get 20% Off",
    description: "Get 20% off when you buy 3 or more streetwear pieces.",
    discount_type: "percentage",
    discount_value: 20,
    minimum_order_value: 0,
    maximum_discount: null,
    usage_limit: null,
    usage_per_customer: 1,
    used_count: 5,
    starts_at: "2026-01-01T00:00:00.000Z",
    expires_at: "2026-12-31T23:59:59.000Z",
    is_active: true,
    first_order_only: 0,
    show_to_shoppers: 1,
    show_on_product_page: 1,
    show_at_checkout: 1,
    show_in_cart: 1,
    highlight_best_offer: 1,
    display_priority: 10,
    department_scope: "both",
    minimum_quantity: 1,
    allow_stacking: 0,
    terms_and_conditions: "Valid on orders above ₹999. Max discount ₹500 per order.",
    ui_bg_color: "#F0FDF4",
    ui_border_color: "#16A34A",
    ui_text_color: "#14532D",
    ui_highlight_label: "BEST PRICE FOR YOU",
    ui_shine_enabled: 1,
    client_request_id: null,
    applies_to: "all",
    product_ids: [],
    category_names: [],
    excluded_product_ids: [],
    excluded_category_names: [],
    deleted_at: null,
    created_at: new Date(Date.now() - 10 * 86400000).toISOString(),
    updated_at: new Date().toISOString(),
    created_by: "Admin",
  },
  {
    id: "cpn_save200",
    code: "SAVE200",
    name: "Flat ₹200 Off",
    description: "Flat ₹200 discount on your order.",
    discount_type: "fixed",
    discount_value: 200,
    minimum_order_value: 0,
    maximum_discount: null,
    usage_limit: null,
    usage_per_customer: 1,
    used_count: 8,
    starts_at: "2026-01-01T00:00:00.000Z",
    expires_at: "2026-12-31T23:59:59.000Z",
    is_active: true,
    first_order_only: 0,
    show_to_shoppers: 1,
    show_on_product_page: 1,
    show_at_checkout: 1,
    show_in_cart: 1,
    highlight_best_offer: 1,
    display_priority: 10,
    department_scope: "both",
    minimum_quantity: 1,
    allow_stacking: 0,
    terms_and_conditions: "Valid on orders above ₹999. Max discount ₹500 per order.",
    ui_bg_color: "#F0FDF4",
    ui_border_color: "#16A34A",
    ui_text_color: "#14532D",
    ui_highlight_label: "BEST PRICE FOR YOU",
    ui_shine_enabled: 1,
    client_request_id: null,
    applies_to: "all",
    product_ids: [],
    category_names: [],
    excluded_product_ids: [],
    excluded_category_names: [],
    deleted_at: null,
    created_at: new Date(Date.now() - 10 * 86400000).toISOString(),
    updated_at: new Date().toISOString(),
    created_by: "Admin",
  },
  {
    id: "cpn_welcome200",
    code: "WELCOME200",
    name: "New Drop ₹200 Flat Off",
    description: "Flat ₹200 off on your streetwear bag above ₹1,499",
    discount_type: "fixed",
    discount_value: 200,
    minimum_order_value: 1499,
    maximum_discount: null,
    usage_limit: null,
    usage_per_customer: 1,
    used_count: 40,
    starts_at: "2026-01-01T00:00:00.000Z",
    expires_at: "2026-12-31T23:59:59.000Z",
    is_active: true,
    first_order_only: 0,
    show_to_shoppers: 1,
    show_on_product_page: 1,
    show_at_checkout: 1,
    show_in_cart: 1,
    highlight_best_offer: 1,
    display_priority: 10,
    department_scope: "both",
    minimum_quantity: 1,
    allow_stacking: 0,
    terms_and_conditions: "Valid on orders above ₹999. Max discount ₹500 per order.",
    ui_bg_color: "#F0FDF4",
    ui_border_color: "#16A34A",
    ui_text_color: "#14532D",
    ui_highlight_label: "BEST PRICE FOR YOU",
    ui_shine_enabled: 1,
    client_request_id: null,
    applies_to: "all",
    product_ids: [],
    category_names: [],
    excluded_product_ids: [],
    excluded_category_names: [],
    deleted_at: null,
    created_at: new Date(Date.now() - 10 * 86400000).toISOString(),
    updated_at: new Date().toISOString(),
    created_by: "Admin",
  },
];

const _mockTierCampaign: any = {
  id: "default",
  is_enabled: 0,
  heading: "UNLOCK UP TO 20% OFF",
  auto_apply: 1,
  show_progress_bar: 1,
  allow_stacking: 0,
  eligible_categories: [],
  excluded_product_ids: [],
  tiers_json: [],
  updated_at: new Date().toISOString(),
  updated_by: "System",
};

const _mockCouponPopupSettings: any = {
  id: "default",
  is_enabled: 0,
  coupon_id: null,
  heading: "UNLOCK EXTRA SAVINGS",
  subheading: "LIMITED TIME DROP",
  description: "Copy this exclusive drop code and apply it at checkout.",
  discount_display_text: null,
  copy_button_text: "Copy Code",
  success_notification_text: "Coupon code copied!",
  image_url: null,
  bg_color: "#FFFFFF",
  heading_color: "#09090B",
  description_color: "#52525B",
  button_color: "#09090B",
  button_text_color: "#FFFFFF",
  coupon_box_color: "#F4F4F5",
  popup_position: "bottom-right",
  show_progress_bar: 1,
  delay_seconds: 1,
  display_duration_seconds: 5,
  frequency: "once_per_session",
  starts_at: null,
  expires_at: null,
  page_visibility_mode: "all_public",
  allowed_pages: "[]",
  show_on_mobile: 1,
  show_on_desktop: 1,
  updated_at: new Date().toISOString(),
  updated_by: "System",
};

const _mockCouponPopupEvents: any[] = [];

const _mockBagRecommendationSettings: any = {
  id: "default",
  enable_empty_bag_recommendations: 1,
  enable_cross_selling: 1,
  empty_bag_heading: "You Might Like",
  empty_bag_subheading: "Find your next favourite fit.",
  empty_bag_mode: "auto",
  empty_bag_priority: "balanced",
  manual_empty_product_ids: "[]",
  max_products: 8,
  enable_quick_add: 1,
  cross_sell_tee_heading: "Complete Your Look",
  cross_sell_tee_subheading: "Pair your tee with the perfect denim.",
  cross_sell_denim_heading: "Style It With",
  cross_sell_denim_subheading: "Find the perfect tee to match your denim.",
  cross_sell_both_heading: "More Essentials For You",
  cross_sell_both_subheading: "Complete your rotation with picks not yet in your bag.",
  updated_at: new Date().toISOString(),
  updated_by: "System",
};

const _mockBagCategoryRules: any[] = [
  {
    id: "rule_tees_to_denim",
    name: "T-Shirts -> Denim",
    trigger_category_slugs: JSON.stringify([
      "classic-tees",
      "essential-tees",
      "heavyweight-tees",
      "oversized-tees",
      "printed-tees",
      "embroidered-tees",
      "t-shirts",
      "tees",
    ]),
    trigger_keywords: JSON.stringify(["tee", "t-shirt", "tshirt", "printed", "embroidery", "oversized"]),
    target_category_slugs: JSON.stringify(["denim"]),
    target_keywords: JSON.stringify(["denim", "jeans", "cargo", "baggy", "wide-leg", "straight", "distressed"]),
    heading: "Complete Your Look",
    subheading: "Pair your tee with the perfect denim.",
    priority: 10,
    is_active: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    updated_by: "System",
  },
  {
    id: "rule_denim_to_tees",
    name: "Denim -> T-Shirts",
    trigger_category_slugs: JSON.stringify(["denim"]),
    trigger_keywords: JSON.stringify(["denim", "jeans", "cargo", "wide-leg", "baggy", "straight", "distressed"]),
    target_category_slugs: JSON.stringify([
      "classic-tees",
      "essential-tees",
      "heavyweight-tees",
      "oversized-tees",
      "printed-tees",
      "embroidered-tees",
      "t-shirts",
      "tees",
    ]),
    target_keywords: JSON.stringify(["tee", "t-shirt", "tshirt", "printed", "embroidery", "oversized"]),
    heading: "Style It With",
    subheading: "Find the perfect tee to match your denim.",
    priority: 20,
    is_active: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    updated_by: "System",
  },
];

const _mockRecommendationEvents: any[] = [];

const _mockCouponUsage: any[] = [
  {
    id: "cusg_demo_1",
    coupon_id: "cpn_riotous10",
    order_id: "ord_demo_1",
    customer_id: "usr_cust_1",
    customer_email: "customer@example.com",
    coupon_code: "RIOTOUS10",
    discount_amount: 150,
    order_amount: 1500,
    used_at: new Date(Date.now() - 2 * 86400000).toISOString(),
  },
  {
    id: "cusg_demo_2",
    coupon_id: "cpn_welcome200",
    order_id: "ord_demo_2",
    customer_id: "usr_cust_2",
    customer_email: "customer2@example.com",
    coupon_code: "WELCOME200",
    discount_amount: 200,
    order_amount: 1800,
    used_at: new Date(Date.now() - 1 * 86400000).toISOString(),
  },
];

const _mockOrders: any[] = [
  {
    id: "ord_1001",
    user_id: "usr_cust_1",
    order_number: "ORD-9842",
    subtotal: 1499,
    discount_amount: 150,
    discount_code: "RIOTOUS10",
    shipping_charge: 0,
    tax_amount: 0,
    total_amount: 1349,
    currency: "INR",
    status: "Shipped",
    payment_status: "Paid",
    payment_method: "Razorpay (Online)",
    stock_state: "Normal",
    shipping_name: "Aarav Sharma",
    shipping_email: "aarav.sharma@example.com",
    shipping_phone: "+91 98765 43210",
    shipping_address: "Flat 402, Skyline Residency, Bandra West, Mumbai, Maharashtra 400050",
    billing_address: "Flat 402, Skyline Residency, Bandra West, Mumbai, Maharashtra 400050",
    courier_name: "BlueDart Express",
    tracking_number: "BD982341209IN",
    tracking_url: "https://www.bluedart.com/tracking/BD982341209IN",
    shipped_at: new Date(Date.now() - 2 * 86400000).toISOString(),
    delivered_at: null,
    cancelled_at: null,
    admin_notes: "Customer requested discreet packaging.",
    created_at: new Date(Date.now() - 3 * 86400000).toISOString(),
    updated_at: new Date(Date.now() - 2 * 86400000).toISOString(),
  },
  {
    id: "ord_1002",
    user_id: "usr_cust_2",
    order_number: "ORD-9843",
    subtotal: 1299,
    discount_amount: 0,
    discount_code: null,
    shipping_charge: 50,
    tax_amount: 0,
    total_amount: 1349,
    currency: "INR",
    status: "Processing",
    payment_status: "Paid",
    payment_method: "UPI (PhonePe)",
    stock_state: "Normal",
    shipping_name: "Priya Patel",
    shipping_email: "priya.patel@example.com",
    shipping_phone: "+91 98123 45678",
    shipping_address: "12, Shanti Niketan Society, Navrangpura, Ahmedabad, Gujarat 380009",
    billing_address: "12, Shanti Niketan Society, Navrangpura, Ahmedabad, Gujarat 380009",
    courier_name: "Delhivery",
    tracking_number: "DLV10928374",
    tracking_url: "https://www.delhivery.com/track/package/DLV10928374",
    shipped_at: null,
    delivered_at: null,
    cancelled_at: null,
    admin_notes: "Priority shipment.",
    created_at: new Date(Date.now() - 1 * 86400000).toISOString(),
    updated_at: new Date(Date.now() - 1 * 86400000).toISOString(),
  },
  {
    id: "ord_1003",
    user_id: "usr_cust_3",
    order_number: "ORD-9844",
    subtotal: 1799,
    discount_amount: 0,
    discount_code: null,
    shipping_charge: 0,
    tax_amount: 0,
    total_amount: 1799,
    currency: "INR",
    status: "Confirmed",
    payment_status: "Pending",
    payment_method: "Cash on Delivery",
    stock_state: "Normal",
    shipping_name: "Rohan Verma",
    shipping_email: "rohan.v@example.com",
    shipping_phone: "+91 97234 56789",
    shipping_address: "Tower B-601, Cyber City Greens, Sector 24, Gurugram, Haryana 122002",
    billing_address: "Tower B-601, Cyber City Greens, Sector 24, Gurugram, Haryana 122002",
    courier_name: null,
    tracking_number: null,
    tracking_url: null,
    shipped_at: null,
    delivered_at: null,
    cancelled_at: null,
    admin_notes: null,
    created_at: new Date(Date.now() - 8 * 3600000).toISOString(),
    updated_at: new Date(Date.now() - 8 * 3600000).toISOString(),
  },
  {
    id: "ord_1004",
    user_id: "usr_cust_4",
    order_number: "ORD-9845",
    subtotal: 1399,
    discount_amount: 0,
    discount_code: null,
    shipping_charge: 0,
    tax_amount: 0,
    total_amount: 1399,
    currency: "INR",
    status: "Pending",
    payment_status: "Pending",
    payment_method: "Cash on Delivery",
    stock_state: "Normal",
    shipping_name: "Ananya Iyer",
    shipping_email: "ananya.iyer@example.com",
    shipping_phone: "+91 99345 67890",
    shipping_address: "45, Indiranagar 100ft Road, Bangalore, Karnataka 560038",
    billing_address: "45, Indiranagar 100ft Road, Bangalore, Karnataka 560038",
    courier_name: null,
    tracking_number: null,
    tracking_url: null,
    shipped_at: null,
    delivered_at: null,
    cancelled_at: null,
    admin_notes: null,
    created_at: new Date(Date.now() - 2 * 3600000).toISOString(),
    updated_at: new Date(Date.now() - 2 * 3600000).toISOString(),
  },
];

const _mockOrderItems: any[] = [
  {
    id: "item_1001",
    order_id: "ord_1001",
    product_id: "prod-acid-wash-tee",
    variant_id: "var-awvt-blk-l",
    design_submission_id: null,
    product_name: "Acid Wash Oversized Tee",
    product_image: "/products/zoro-olive-1.jpg",
    quantity: 1,
    price: 1499,
    selected_size: "L",
    selected_color: "Vintage Black",
    subtotal: 1499,
    created_at: new Date(Date.now() - 3 * 86400000).toISOString(),
  },
  {
    id: "item_1002",
    order_id: "ord_1002",
    product_id: "prod-cyberpunk-tee",
    variant_id: "var-cpgt-blk-m",
    design_submission_id: null,
    product_name: "Cyberpunk Graphic Tee",
    product_image: "/products/zoro-black-1.jpg",
    quantity: 1,
    price: 1299,
    selected_size: "M",
    selected_color: "Jet Black",
    subtotal: 1299,
    created_at: new Date(Date.now() - 1 * 86400000).toISOString(),
  },
  {
    id: "item_1003",
    order_id: "ord_1003",
    product_id: "prod-anime-heavyweight-tee",
    variant_id: "var-aahw-mrn-xl",
    design_submission_id: null,
    product_name: "Heavyweight Boxy Tee",
    product_image: "/products/zenitsu-maroon-1.jpg",
    quantity: 1,
    price: 1799,
    selected_size: "XL",
    selected_color: "Off-White",
    subtotal: 1799,
    created_at: new Date(Date.now() - 8 * 3600000).toISOString(),
  },
  {
    id: "item_1004",
    order_id: "ord_1004",
    product_id: "prod-oversized-black-tee",
    variant_id: "var-obts-blk-s",
    design_submission_id: null,
    product_name: "Distressed Street Tee",
    product_image: "/products/zoro-black-2.jpg",
    quantity: 1,
    price: 1399,
    selected_size: "S",
    selected_color: "Washed Grey",
    subtotal: 1399,
    created_at: new Date(Date.now() - 2 * 3600000).toISOString(),
  },
];

const _mockReturns: any[] = [];
const _mockReviews: any[] = INITIAL_PRODUCT_REVIEWS.map((r) => ({
  ...r,
  images: typeof r.images === "string" ? JSON.parse(r.images) : r.images,
}));
const _mockDesignSubmissions: any[] = [];
const _mockInventoryTransactions: any[] = [];
const _mockInvoices: any[] = [];
const _mockInvoiceSequences = new Map<number, number>([[2026, 2]]);
let _mockProductHighlights: any[] = [];
let _mockProductSpecifications: any[] = [];
let _mockProductOffers: any[] = [];
const _mockFeaturedCollections: any[] = [
  {
    id: "men_best_sellers",
    title: "Men's Best Sellers",
    slug: "men/best-sellers",
    department: "men",
    collection_type: "best_sellers",
    description: "Verified customer favorites and top-selling heavyweight streetwear for men.",
    banner_url: null,
    is_enabled: 1,
    display_order: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "men_latest_edition",
    title: "Men's Latest Edition",
    slug: "men/latest-edition",
    department: "men",
    collection_type: "latest_edition",
    description: "Fresh seasonal drops, limited releases, and oversized DTF graphic tees for men.",
    banner_url: null,
    is_enabled: 1,
    display_order: 2,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "women_best_sellers",
    title: "Women's Best Sellers",
    slug: "women/best-sellers",
    department: "women",
    collection_type: "best_sellers",
    description: "Curated best-selling streetwear, relaxed silhouettes, and everyday statement tees for women.",
    banner_url: null,
    is_enabled: 1,
    display_order: 3,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "women_latest_edition",
    title: "Women's Latest Edition",
    slug: "women/latest-edition",
    department: "women",
    collection_type: "latest_edition",
    description: "New seasonal arrivals, cropped fits, baby tees, and oversized streetwear for women.",
    banner_url: null,
    is_enabled: 1,
    display_order: 4,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];
let _mockFeaturedCollectionItems: any[] = [];
let _mockProductBundles: any[] = [];
const _mockWebsiteMedia = new Map<string, any>();
const _mockRateLimits = new Map<string, any>();
const _mockPasswordResets = new Map<string, any>();

export function removeMockProduct(productIdOrSlug: string): boolean {
  if (!productIdOrSlug) return false;
  const norm = String(productIdOrSlug).toLowerCase().trim();
  const idx = _mockProducts.findIndex(
    (p) => String(p.id).toLowerCase() === norm || String(p.slug).toLowerCase() === norm,
  );
  if (idx !== -1) {
    const [removed] = _mockProducts.splice(idx, 1);
    _mockVariants = _mockVariants.filter((v) => String(v.product_id) !== String(removed.id));
    _mockProductHighlights = _mockProductHighlights.filter(
      (h) => String(h.product_id) !== String(removed.id),
    );
    _mockProductSpecifications = _mockProductSpecifications.filter(
      (s) => String(s.product_id) !== String(removed.id),
    );
    _mockProductOffers = _mockProductOffers.filter(
      (o) => String(o.product_id) !== String(removed.id),
    );
    return true;
  }
  return false;
}

export function getDatabaseUrl(): string | null {
  if (typeof process !== "undefined" && process.env?.DATABASE_URL) {
    return process.env.DATABASE_URL.trim();
  }
  if (typeof globalThis !== "undefined") {
    const g = globalThis as any;
    if (g.DATABASE_URL) return String(g.DATABASE_URL).trim();
    if (g.__env__?.DATABASE_URL) return String(g.__env__.DATABASE_URL).trim();
    if (g.process?.env?.DATABASE_URL) return String(g.process.env.DATABASE_URL).trim();
  }
  return null;
}

// Known columns containing serialized JSON that should be parsed when returned
const JSON_COLUMNS = new Set([
  "images",
  "sizes",
  "colors",
  "color_variants",
  "tags",
  "features",
  "care_instructions",
  "manufacturing_info",
  "size_measurements",
  "product_variants",
  "variants",
  "product_images",
  "sizeStock",
  "highlights",
  "specifications",
  "offers",
  "items",
  "canvases",
  "preview_images",
  "product_ids",
  "category_names",
  "excluded_product_ids",
  "excluded_category_names",
  "config",
  "details",
  "headers",
  "mapping",
  "permissions",
  "eligible_products",
  "eligible_categories",
  "seller_details",
  "customer_details",
  "items_snapshot",
  "totals_snapshot",
  "tax_breakup",
]);

function parseJsonFields(row: any): any {
  if (!row || typeof row !== "object") return row;
  const parsed = { ...row };
  for (const [key, val] of Object.entries(parsed)) {
    if (typeof val === "string" && JSON_COLUMNS.has(key)) {
      try {
        parsed[key] = JSON.parse(val);
      } catch {
        // Keep string if not valid JSON
      }
    }
  }
  return parsed;
}

/**
 * Normalizes PostgreSQL query strings and parameters to SQLite / Cloudflare D1 syntax.
 */
function transformPgSqlToD1(strings: TemplateStringsArray | string[] | string, values: any[] = []) {
  let rawSql = "";
  const finalBindings: any[] = [];
  let stripNextClosingParen = false;

  if (typeof strings === "string") {
    rawSql = strings;
    for (const v of values) {
      if (typeof v === "boolean") {
        finalBindings.push(v ? 1 : 0);
      } else if (v instanceof Date) {
        finalBindings.push(v.toISOString());
      } else if (v !== null && typeof v === "object" && !Array.isArray(v)) {
        finalBindings.push(JSON.stringify(v));
      } else {
        finalBindings.push(v);
      }
    }
  } else if (Array.isArray(strings)) {
    for (let i = 0; i < strings.length; i++) {
      let part = strings[i];
      if (stripNextClosingParen) {
        part = part.replace(/^(\s*::[a-zA-Z0-9_]+(\[\])?)?\s*\)/, "");
        stripNextClosingParen = false;
      }
      rawSql += part;

      if (i < values.length) {
        const val = values[i];
        if (Array.isArray(val)) {
          const anyMatch = rawSql.match(/(=?\s*ANY\s*\(\s*)$/i);
          const inParenMatch = rawSql.match(/(\b(?:NOT\s+)?IN\s*\(\s*)$/i);
          if (anyMatch) {
            rawSql = rawSql.slice(0, -anyMatch[1].length);
            if (val.length === 0) {
              rawSql += "IN (NULL)";
            } else {
              rawSql += `IN (${val.map(() => "?").join(", ")})`;
              finalBindings.push(...val);
            }
            stripNextClosingParen = true;
          } else if (inParenMatch) {
            const matchedKeyword = inParenMatch[1].trim().replace(/\($/, "").trim().toUpperCase();
            rawSql = rawSql.slice(0, -inParenMatch[1].length);
            if (val.length === 0) {
              rawSql += `${matchedKeyword} (NULL)`;
            } else {
              rawSql += `${matchedKeyword} (${val.map(() => "?").join(", ")})`;
              finalBindings.push(...val);
            }
            stripNextClosingParen = true;
          } else {
            if (val.length === 0) {
              rawSql += "NULL";
            } else {
              rawSql += `(${val.map(() => "?").join(", ")})`;
              finalBindings.push(...val);
            }
          }
        } else if (typeof val === "boolean") {
          rawSql += "?";
          finalBindings.push(val ? 1 : 0);
        } else if (val instanceof Date) {
          rawSql += "?";
          finalBindings.push(val.toISOString());
        } else if (val !== null && typeof val === "object") {
          rawSql += "?";
          finalBindings.push(JSON.stringify(val));
        } else {
          rawSql += "?";
          finalBindings.push(val);
        }
      }
    }
  }

  // Handle DDL / procedural blocks
  if (rawSql.includes("DO $$") || rawSql.includes("DROP CONSTRAINT IF EXISTS")) {
    return { sql: "", bindings: [], skip: true };
  }

  // Strip Postgres typecasts
  rawSql = rawSql.replace(/::[a-zA-Z0-9_]+(\[\])?/g, "");

  // Functions: NOW() -> CURRENT_TIMESTAMP
  rawSql = rawSql.replace(/\bNOW\(\)/gi, "CURRENT_TIMESTAMP");

  // Date compatibility transformations for SQLite / D1
  rawSql = rawSql.replace(
    /DATE_TRUNC\s*\(\s*['"]month['"]\s*,\s*CURRENT_DATE\s*\)/gi,
    "date('now', 'start of month')",
  );
  rawSql = rawSql.replace(
    /DATE_TRUNC\s*\(\s*['"]month['"]\s*,\s*([^)]+)\s*\)/gi,
    "date($1, 'start of month')",
  );
  rawSql = rawSql.replace(
    /TO_CHAR\s*\(\s*([^,]+)\s*,\s*['"]YYYY-MM-DD['"]\s*\)/gi,
    "substr($1, 1, 10)",
  );
  rawSql = rawSql.replace(
    /CURRENT_DATE\s*-\s*INTERVAL\s*['"]([0-9]+)\s*days['"]/gi,
    "date('now', '-$1 days')",
  );
  rawSql = rawSql.replace(
    /CURRENT_DATE\s*\+\s*INTERVAL\s*['"]([0-9]+)\s*days['"]/gi,
    "date('now', '+$1 days')",
  );
  rawSql = rawSql.replace(/\bCURRENT_DATE\b/gi, "date('now')");

  // to_regclass -> sqlite_master table check
  rawSql = rawSql.replace(
    /to_regclass\('public\.([a-zA-Z0-9_]+)'\)\s+IS\s+NOT\s+NULL/gi,
    "(SELECT 1 FROM sqlite_master WHERE type='table' AND name='$1') IS NOT NULL",
  );

  // JSON functions
  rawSql = rawSql.replace(/\bjsonb_agg\b/gi, "json_group_array");
  rawSql = rawSql.replace(/\bjsonb_build_object\b/gi, "json_object");
  rawSql = rawSql.replace(/\bjsonb_typeof\b/gi, "json_type");
  rawSql = rawSql.replace(/\bjsonb_array_length\b/gi, "json_array_length");
  rawSql = rawSql.replace(/\bjsonb_build_array\b/gi, "json_array");
  rawSql = rawSql.replace(/->>\s*0\b/g, ", '$[0]')");
  rawSql = rawSql.replace(/->\s*0\b/g, ", '$[0]')");

  // ILIKE -> LIKE
  rawSql = rawSql.replace(/\bILIKE\b/gi, "LIKE");

  return { sql: rawSql.trim(), bindings: finalBindings, skip: false };
}

/**
 * Creates a tagged-template `sql` execution interface wrapping Cloudflare D1.
 */
function createD1Sql(initialD1?: any) {
  const resolveD1 = () => getD1Binding() || initialD1;

  const d1Sql = async (
    strings: TemplateStringsArray | string[] | string,
    ...values: any[]
  ): Promise<any[]> => {
    const d1 = resolveD1();
    if (!d1) {
      throw new Error("Cloudflare D1 binding (env.DB) is unavailable in current request context");
    }
    const { sql, bindings, skip } = transformPgSqlToD1(strings, values);
    if (skip || !sql) {
      return [];
    }

    try {
      const stmt = bindings.length > 0 ? d1.prepare(sql).bind(...bindings) : d1.prepare(sql);
      const res = await stmt.all();
      const rows = res.results || [];
      return rows.map((r: any) => parseJsonFields(r));
    } catch (err: any) {
      console.error(
        "[Cloudflare D1 Query Error]:",
        err?.message || err,
        "\nSQL:",
        sql,
        "\nBindings:",
        bindings,
      );
      throw err;
    }
  };

  (d1Sql as any).query = async (str: string, ...bindings: any[]) => {
    return d1Sql(str, ...bindings);
  };

  /** Runs multiple prepared D1 statements in a single network subrequest via d1.batch(). */
  (d1Sql as any).batch = async (
    statements: Array<{ strings: TemplateStringsArray | string[] | string; values?: any[] }>,
  ): Promise<any[][]> => {
    const d1 = resolveD1();
    if (!d1 || typeof d1.batch !== "function") {
      return Promise.all(statements.map((s) => d1Sql(s.strings, ...(s.values || []))));
    }
    const prepared: any[] = [];
    const indexMap: number[] = [];
    const out: any[][] = statements.map(() => []);

    for (let i = 0; i < statements.length; i++) {
      const s = statements[i];
      const { sql, bindings, skip } = transformPgSqlToD1(s.strings, s.values || []);
      if (skip || !sql) continue;
      prepared.push(bindings.length > 0 ? d1.prepare(sql).bind(...bindings) : d1.prepare(sql));
      indexMap.push(i);
    }

    if (prepared.length === 0) return out;
    const results = await d1.batch(prepared);
    for (let j = 0; j < results.length; j++) {
      const rows = results[j]?.results || [];
      out[indexMap[j]] = rows.map((r: any) => parseJsonFields(r));
    }
    return out;
  };

  return d1Sql;
}

/**
 * D1 REST API Client for Local Node.js development.
 * Allows local development server to query live D1 database.
 */
let _cachedRestToken: string | null = null;
export function getLocalD1Token(forceRefresh: boolean = false): string | null {
  if (typeof process !== "undefined" && process.env?.CLOUDFLARE_API_TOKEN) {
    return process.env.CLOUDFLARE_API_TOKEN.trim();
  }
  if (!forceRefresh && _cachedRestToken) {
    return _cachedRestToken === "EXPIRED" ? null : _cachedRestToken;
  }
  try {
    if (typeof process !== "undefined" && process.versions?.node) {
      let fs: any = null;
      let path: any = null;
      let os: any = null;

      if (typeof (process as any).getBuiltinModule === "function") {
        fs =
          (process as any).getBuiltinModule("fs") || (process as any).getBuiltinModule("node:fs");
        path =
          (process as any).getBuiltinModule("path") ||
          (process as any).getBuiltinModule("node:path");
        os =
          (process as any).getBuiltinModule("os") || (process as any).getBuiltinModule("node:os");
      }

      if (fs && path && os) {
        const home = os.homedir();
        const candidatePaths = [
          path.join(
            home,
            "AppData",
            "Roaming",
            "xdg.config",
            ".wrangler",
            "config",
            "default.toml",
          ),
          path.join(home, ".config", ".wrangler", "config", "default.toml"),
          path.join(home, ".wrangler", "config", "default.toml"),
        ];

        for (const tomlPath of candidatePaths) {
          if (fs.existsSync(tomlPath)) {
            const toml = fs.readFileSync(tomlPath, "utf8");
            const m = toml.match(/oauth_token\s*=\s*"([^"]+)"/);
            if (m) {
              _cachedRestToken = m[1];
              return _cachedRestToken;
            }
          }
        }
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function createD1RestSql() {
  const accountId = "f243cdf7bf870b1000051f76985db609";
  const databaseId = "7487ac0f-706e-4560-baf8-e79031b2dd5e";

  const restSql = async (
    strings: TemplateStringsArray | string[] | string,
    ...values: any[]
  ): Promise<any[]> => {
    const token = getLocalD1Token();
    if (!token) {
      const fallbackSql = getSql();
      return fallbackSql(strings, ...values);
    }

    const { sql, bindings, skip } = transformPgSqlToD1(strings, values);
    if (skip || !sql) return [];

    let res: Response;
    try {
      res = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ sql, params: bindings }),
        },
      );
    } catch {
      _cachedRestToken = "EXPIRED";
      _cachedSql = null;
      _cachedSqlMode = null;
      const fallbackSql = getSql();
      return fallbackSql(strings, ...values);
    }

    let data: any;
    try {
      data = await res.json();
    } catch {
      data = { errors: [{ message: "Invalid JSON response" }] };
    }

    if (
      res.status === 401 ||
      (data.errors &&
        data.errors.some(
          (e: any) =>
            e.code === 10000 ||
            e.code === 7403 ||
            String(e.message || "").toLowerCase().includes("auth"),
        ))
    ) {
      // Local D1 token expired, invalidate and immediately fall back to local engine
      _cachedRestToken = "EXPIRED";
      _cachedSql = null;
      _cachedSqlMode = null;
      const fallbackSql = getSql();
      return fallbackSql(strings, ...values);
    }

    if (data.errors && data.errors.length > 0) {
      throw new Error(data.errors.map((e: any) => e.message).join(", "));
    }
    const rows = data.result?.[0]?.results || [];
    return rows.map((r: any) => parseJsonFields(r));
  };

  (restSql as any).query = async (str: string, ...bindings: any[]) => {
    return restSql(str, ...bindings);
  };

  return restSql;
}

let _cachedSql: any = null;
let _cachedSqlMode: string | null = null;

export function getSql() {
  const useNeon = typeof process !== "undefined" && process.env?.USE_NEON === "true";
  const localD1Token = getLocalD1Token();

  // 1. In local Node.js development, connect to the real Cloudflare D1 database via REST
  if (typeof process !== "undefined" && process.versions?.node && localD1Token && !useNeon) {
    if (_cachedSql && _cachedSqlMode === "d1-rest") {
      return _cachedSql;
    }
    _cachedSql = createD1RestSql();
    _cachedSqlMode = "d1-rest";
    return _cachedSql;
  }

  // 2. Cloudflare D1 Native Edge Binding (resolve live binding per request via AsyncLocalStorage; never cache request-scoped binding)
  const d1 = getD1Binding();
  if (d1) {
    return createD1Sql(d1);
  }

  // 3. Explicit Rollback to Neon PostgreSQL if requested
  const neonUrl = getDatabaseUrl();
  if (useNeon && neonUrl) {
    if (_cachedSql && _cachedSqlMode === `neon-${neonUrl}`) {
      return _cachedSql;
    }
    _cachedSql = neon(neonUrl);
    _cachedSqlMode = `neon-${neonUrl}`;
    return _cachedSql;
  }

  // 4. In-Memory Mock Database Engine (Priority 4 - Local offline fallback)
  {
    /** Parses `INSERT INTO <table> (<cols>) VALUES (<vals>)` handling quoted commas and nested parens. */
    const parseMockInsertRow = (
      queryStr: string,
      tableName: string,
      values: any[],
    ): Record<string, any> | null => {
      const normalizedSql = queryStr.replace(/\n/g, " ");
      const colMatch = new RegExp(
        `insert\\s+into\\s+${tableName}\\s*\\(([^)]+)\\)\\s*values\\s*\\(`,
        "i",
      ).exec(normalizedSql);
      if (!colMatch) return null;

      const cols = colMatch[1].split(",").map((c) => c.trim().toLowerCase());
      const startIdx = colMatch.index + colMatch[0].length;
      let depth = 1;
      let inQuote = false;
      let pos = startIdx;
      for (; pos < normalizedSql.length && depth > 0; pos++) {
        const ch = normalizedSql[pos];
        if (ch === "'") {
          if (inQuote && normalizedSql[pos + 1] === "'") pos++;
          else inQuote = !inQuote;
        } else if (!inQuote) {
          if (ch === "(") depth++;
          else if (ch === ")") depth--;
        }
      }

      const valsBody = normalizedSql.slice(startIdx, Math.max(startIdx, pos - 1));
      const valsRaw: string[] = [];
      let cur = "";
      let q = false;
      let pd = 0;
      for (let i = 0; i < valsBody.length; i++) {
        const ch = valsBody[i];
        if (ch === "'") {
          cur += ch;
          if (q && valsBody[i + 1] === "'") {
            cur += "'";
            i++;
          } else {
            q = !q;
          }
        } else if (!q) {
          if (ch === "(") pd++;
          else if (ch === ")") pd = Math.max(0, pd - 1);
          if (ch === "," && pd === 0) {
            valsRaw.push(cur.trim());
            cur = "";
            continue;
          }
          cur += ch;
        } else {
          cur += ch;
        }
      }
      if (cur.trim()) valsRaw.push(cur.trim());

      const parsed: Record<string, any> = {};
      cols.forEach((col, idx) => {
        const tok = valsRaw[idx] ?? "";
        const tokLow = tok.toLowerCase();
        const vm = /^__VAL_(\d+)__(?:::[a-z0-9_]+(?:\[\])?)?$/i.exec(tok);
        if (vm) {
          let v = values[parseInt(vm[1], 10)];
          if (
            typeof v === "string" &&
            (v.startsWith("[") || v.startsWith("{")) &&
            /::jsonb?/i.test(tok)
          ) {
            try {
              v = JSON.parse(v);
            } catch {
              /* keep string */
            }
          }
          parsed[col] = v;
        } else if (tokLow === "now()" || tokLow === "current_timestamp") {
          parsed[col] = new Date().toISOString();
        } else if (tokLow === "null") {
          parsed[col] = null;
        } else if (tok.startsWith("'") && tok.endsWith("'")) {
          parsed[col] = tok.slice(1, -1);
        } else if (tokLow === "true") {
          parsed[col] = true;
        } else if (tokLow === "false") {
          parsed[col] = false;
        } else if (tok !== "" && !Number.isNaN(Number(tok))) {
          parsed[col] = Number(tok);
        }
      });
      return parsed;
    };

    const mockSql = async (strings: TemplateStringsArray | string[] | string, ...values: any[]) => {
      let queryStr = "";
      if (typeof strings === "string") {
        queryStr = strings;
      } else if (Array.isArray(strings)) {
        queryStr = strings
          .reduce((acc, str, i) => acc + str + (values[i] !== undefined ? `__VAL_${i}__` : ""), "")
          .trim();
      }
      const lower = queryStr.toLowerCase();

      if (
        (lower.startsWith("select count") || lower.includes("(select count(*)")) &&
        !lower.includes("from coupon_usage") &&
        !lower.includes("from coupons") &&
        !lower.includes("from orders") &&
        !lower.includes("from order_items") &&
        !lower.includes("coupon_popup_events") &&
        !lower.includes("recommendation_events") &&
        !lower.includes("from reviews")
      ) {
        return [
          {
            count: _mockProducts.length,
            order_count: 0,
            product_count: _mockProducts.length,
            customer_count: 0,
            total_sales: 0,
            sales_today: 0,
            sales_month: 0,
            total_products: _mockProducts.length,
          },
        ];
      }

      if (lower.includes("return_settings")) {
        return [{ id: "default", window_days: 7, require_delivered: 1 }];
      }

      if (lower.includes("store_settings")) {
        if (lower.startsWith("select")) {
          return [{ ..._mockStoreSettings }];
        }
        if (lower.startsWith("insert")) {
          const parsedRow = parseMockInsertRow(queryStr, "store_settings", values);
          const isDoNothing = lower.includes("do nothing");
          if (parsedRow && (!isDoNothing || !_mockStoreSettings.id)) {
            for (const [k, v] of Object.entries(parsedRow)) {
              if (v !== undefined) _mockStoreSettings[k] = v;
            }
            _mockStoreSettings.updated_at = new Date().toISOString();
          }
          return [{ ..._mockStoreSettings }];
        }
        if (lower.startsWith("update")) {
          const setStart = lower.indexOf(" set ");
          const whereIdx = lower.indexOf(" where ", Math.max(0, setStart));
          const setSection =
            setStart >= 0
              ? queryStr.slice(setStart + 5, whereIdx >= 0 ? whereIdx : queryStr.length)
              : queryStr;
          const assignmentRegex =
            /([a-zA-Z0-9_]+)\s*=\s*(?:COALESCE\(\s*)?(__VAL_(\d+)__|NULL|null|NOW\(\)|now\(\)|CURRENT_TIMESTAMP|current_timestamp|0|1|true|false)/g;
          let m: RegExpExecArray | null;
          while ((m = assignmentRegex.exec(setSection)) !== null) {
            const field = m[1].toLowerCase();
            const tok = m[2];
            const valIdx = m[3] !== undefined ? parseInt(m[3], 10) : undefined;
            const tokLow = tok.toLowerCase();
            if (tokLow === "null") {
              _mockStoreSettings[field] = null;
            } else if (tokLow === "now()" || tokLow === "current_timestamp") {
              _mockStoreSettings[field] = new Date().toISOString();
            } else if (tokLow === "0") {
              _mockStoreSettings[field] = 0;
            } else if (tokLow === "1") {
              _mockStoreSettings[field] = 1;
            } else if (tokLow === "true") {
              _mockStoreSettings[field] = true;
            } else if (tokLow === "false") {
              _mockStoreSettings[field] = false;
            } else if (valIdx !== undefined && values[valIdx] !== null && values[valIdx] !== undefined) {
              _mockStoreSettings[field] = values[valIdx];
            }
          }
          _mockStoreSettings.updated_at = new Date().toISOString();
          return [{ ..._mockStoreSettings }];
        }
        return [{ ..._mockStoreSettings }];
      }

      if (lower.includes("admin_audit_log")) {
        if (lower.startsWith("insert")) {
          const entry = {
            id: values[0] ? String(values[0]) : `aud_${Date.now()}`,
            actor_id: values[1] ? String(values[1]) : null,
            actor_email: values[2] ? String(values[2]) : null,
            action: values[3] ? String(values[3]) : "Action",
            entity_type: values[4] ? String(values[4]) : null,
            entity_id: values[5] ? String(values[5]) : null,
            details: values[6] ?? "{}",
            module: values[7] ? String(values[7]) : "General",
            target_name: values[8] ? String(values[8]) : null,
            ip_address: values[9] ? String(values[9]) : null,
            user_agent: values[10] ? String(values[10]) : null,
            created_at: new Date().toISOString(),
          };
          _mockAuditLogs.unshift(entry);
          return [entry];
        }
        if (lower.startsWith("select")) {
          return [..._mockAuditLogs].slice(0, 100);
        }
        if (lower.startsWith("delete")) {
          _mockAuditLogs.length = 0;
          return [];
        }
      }

      if (lower.includes("amazon_export_templates")) {
        if (lower.startsWith("select")) {
          const activeOnly = lower.includes("is_active = 1") || lower.includes("is_active = true");
          const idVal = values[0] ? String(values[0]) : "";
          let rows = activeOnly
            ? _mockAmazonTemplates.filter((t) => t.is_active === 1 || t.is_active === true)
            : [..._mockAmazonTemplates];
          if (lower.includes("where id =") && idVal) {
            rows = rows.filter((t) => String(t.id) === idVal);
          }
          return rows;
        }
        if (lower.startsWith("insert")) {
          const parseMaybeJson = (v: any, fb: any) => {
            if (typeof v !== "string") return v ?? fb;
            try {
              return JSON.parse(v);
            } catch {
              return fb;
            }
          };
          const tmpl = {
            id: values[0] ? String(values[0]) : `amz_${Date.now()}`,
            name: values[1] ? String(values[1]) : "Template",
            purpose: values[2] ? String(values[2]) : "General",
            file_name: values[3] ? String(values[3]) : "template.xlsx",
            file_format: values[4] ? String(values[4]) : "xlsx",
            headers: parseMaybeJson(values[5], []),
            mapping: parseMaybeJson(values[6], {}),
            is_active: 1,
            created_by: values[7] ? String(values[7]) : "Admin",
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          _mockAmazonTemplates.unshift(tmpl);
          return [tmpl];
        }
        if (lower.startsWith("update")) {
          const targetId = values[values.length - 1] ? String(values[values.length - 1]) : "";
          const tmpl = _mockAmazonTemplates.find((t) => String(t.id) === targetId);
          if (tmpl) {
            if (lower.includes("is_active = false") || lower.includes("is_active = 0")) {
              tmpl.is_active = 0;
            } else if (values[0]) {
              try {
                tmpl.mapping = typeof values[0] === "string" ? JSON.parse(values[0]) : values[0];
              } catch {
                /* keep mapping */
              }
            }
            tmpl.updated_at = new Date().toISOString();
            return [tmpl];
          }
          return [];
        }
      }

      // SELECT from products
      if (lower.includes("from products") && !lower.includes("from reviews") && !lower.includes("delete from")) {
        if (lower.includes("select 1")) {
          return _mockProducts.length > 0 ? [{ 1: 1 }] : [];
        }
        const mapProd = (p: any, isActiveOnly = false) => {
          const prodVariants = _mockVariants.filter((v) => String(v.product_id) === String(p.id));
          const prodHighlights = _mockProductHighlights
            .filter(
              (h) =>
                String(h.product_id) === String(p.id) && (!isActiveOnly || h.is_active !== false),
            )
            .sort((a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0));
          const prodSpecs = _mockProductSpecifications
            .filter(
              (s) =>
                String(s.product_id) === String(p.id) && (!isActiveOnly || s.is_active !== false),
            )
            .sort((a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0));
          const prodOffers = _mockProductOffers
            .filter(
              (o) =>
                String(o.product_id) === String(p.id) && (!isActiveOnly || o.is_active !== false),
            )
            .sort((a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0));

          return {
            ...p,
            production_type: p.production_type || "dtf",
            mrp: p.mrp ?? p.compare_at_price ?? p.price,
            compare_at_price: p.compare_at_price ?? p.mrp ?? p.price,
            product_variants: prodVariants,
            variants: prodVariants,
            highlights: prodHighlights,
            specifications: prodSpecs,
            offers: prodOffers,
          };
        };

        if (
          lower.includes("where") &&
          (/\b(p\.)?(slug|id)\s*=/i.test(lower) || lower.includes("id::text =")) &&
          !lower.includes("product_id")
        ) {
          const matchVal = values[0] ? String(values[0]).toLowerCase() : "";
          const found = _mockProducts.find(
            (p) =>
              String(p.slug).toLowerCase() === matchVal || String(p.id).toLowerCase() === matchVal,
          );
          return found ? [mapProd(found, false)] : [];
        }

        return _mockProducts.map((p) => mapProd(p, true));
      }

      // SELECT from product_variants
      if (lower.includes("from product_variants")) {
        if (lower.includes("where product_id in")) {
          const ids = Array.isArray(values[0]) ? values[0].map(String) : values.map(String);
          const idSet = new Set(ids.map((id) => id.toLowerCase().trim()));
          return _mockVariants.filter((v) => idSet.has(String(v.product_id).toLowerCase().trim()));
        }
        if (lower.includes("product_id =")) {
          const id = values[0] ? String(values[0]).toLowerCase().trim() : "";
          return _mockVariants.filter((v) => String(v.product_id).toLowerCase().trim() === id);
        }
        return [..._mockVariants];
      }

      // UPDATE profiles (account profile / password change in Settings)
      if (lower.startsWith("update") && lower.includes("profiles")) {
        const targetId = values[values.length - 1] ? String(values[values.length - 1]) : "";
        const target = _mockProfiles.find(
          (p) => String(p.id) === targetId || String(p.email).toLowerCase() === targetId.toLowerCase(),
        );
        if (target) {
          const setStart = lower.indexOf(" set ");
          const whereIdx = lower.indexOf(" where ", Math.max(0, setStart));
          const setSection =
            setStart >= 0
              ? queryStr.slice(setStart + 5, whereIdx >= 0 ? whereIdx : queryStr.length)
              : queryStr;
          const assignmentRegex = /([a-zA-Z0-9_]+)\s*=\s*(__VAL_(\d+)__|NULL|null|NOW\(\)|now\(\))/g;
          let m: RegExpExecArray | null;
          while ((m = assignmentRegex.exec(setSection)) !== null) {
            const field = m[1].toLowerCase();
            const tok = m[2];
            const valIdx = m[3] !== undefined ? parseInt(m[3], 10) : undefined;
            if (tok.toLowerCase() === "null") target[field] = null;
            else if (tok.toLowerCase() === "now()") target[field] = new Date().toISOString();
            else if (valIdx !== undefined) target[field] = values[valIdx];
          }
          target.updated_at = new Date().toISOString();
          return [target];
        }
        return [];
      }

      // SELECT from profiles
      if (lower.includes("from profiles")) {
        if (lower.includes("where")) {
          const emailMatch = /lower\(email\)\s*=\s*lower\(__VAL_(\d+)__\)|email\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
          const idMatch = /where\s+id(?:::text)?\s*=\s*__VAL_(\d+)__|and\s+id(?:::text)?\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
          const emailIdx = emailMatch ? Number(emailMatch[1] ?? emailMatch[2]) : -1;
          const idIdx = idMatch ? Number(idMatch[1] ?? idMatch[2]) : -1;
          const emailVal =
            emailIdx >= 0
              ? String(values[emailIdx] || "")
              : values.find((v) => typeof v === "string" && v.includes("@")) || "";
          const idVal = idIdx >= 0 ? String(values[idIdx] || "") : "";
          const isAnd = lower.includes(" and ");

          if (emailVal && idVal && isAnd) {
            const found = _mockProfiles.find(
              (p) =>
                String(p.id) === idVal &&
                String(p.email).toLowerCase() === String(emailVal).toLowerCase(),
            );
            return found ? [found] : [];
          }
          if (emailVal) {
            const found = _mockProfiles.find(
              (p) => p.email.toLowerCase() === String(emailVal).toLowerCase(),
            );
            return found ? [found] : [];
          }
          const rawIdVal = idVal || (values[0] ? String(values[0]) : "");
          const found = _mockProfiles.find((p) => p.id === rawIdVal);
          return found ? [found] : [];
        }
        return [..._mockProfiles];
      }

      // SELECT from coupons
      if (lower.includes("from coupons")) {
        const normSqlCode = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/\s+/g, "");
        const requireNotDeleted = lower.includes("deleted_at is null");
        const requireArchived = lower.includes("deleted_at is not null");
        if (lower.includes("client_request_id =")) {
          const reqVal = values[0] ? String(values[0]).trim() : "";
          if (!reqVal) return [];
          const found = _mockCoupons.find((c) => String(c.client_request_id || "") === reqVal);
          return found ? [parseJsonFields({ ...found })] : [];
        }
        if (lower.includes("where id =") && !lower.includes("id !=")) {
          const quotedIdMatch = /where\s+id\s*=\s*'([^']+)'/i.exec(queryStr);
          const idVal = values[0] ? String(values[0]) : quotedIdMatch ? quotedIdMatch[1] : "";
          const found = _mockCoupons.find(
            (c) =>
              String(c.id) === idVal &&
              (!requireNotDeleted || !c.deleted_at) &&
              (!requireArchived || Boolean(c.deleted_at)),
          );
          return found ? [parseJsonFields({ ...found })] : [];
        }
        if (lower.includes("upper(") || lower.includes("code =")) {
          const codeVal = values[0] ? normSqlCode(values[0]) : "";
          const exclMatch = /id\s*!=\s*__VAL_(\d+)__/i.exec(queryStr);
          const excludeId = exclMatch ? String(values[parseInt(exclMatch[1], 10)] || "") : "";
          const requireActive = lower.includes("is_active = 1") || lower.includes("is_active = true");
          const found = _mockCoupons.find(
            (c) =>
              normSqlCode(c.code) === codeVal &&
              (!requireNotDeleted || !c.deleted_at) &&
              (!requireArchived || Boolean(c.deleted_at)) &&
              (!excludeId || String(c.id) !== excludeId) &&
              (!requireActive || c.is_active === true || c.is_active === 1),
          );
          return found ? [parseJsonFields({ ...found })] : [];
        }
        return _mockCoupons
          .filter((c) => (!requireNotDeleted || !c.deleted_at) && (!requireArchived || Boolean(c.deleted_at)))
          .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
          .map((c) => parseJsonFields({ ...c }));
      }

      // INSERT INTO coupons (enforces normalized code uniqueness & idempotency like D1)
      if (lower.includes("insert into coupons")) {
        const parsedRow = parseMockInsertRow(queryStr, "coupons", values);
        const now = new Date().toISOString();
        const rawCode = String(parsedRow?.code || values[1] || "")
          .trim()
          .toUpperCase()
          .replace(/\s+/g, "");
        const reqId = parsedRow?.client_request_id ? String(parsedRow.client_request_id) : null;

        if (reqId && _mockCoupons.some((c) => c.client_request_id && c.client_request_id === reqId)) {
          throw new Error("D1_ERROR: UNIQUE constraint failed: coupons.client_request_id: SQLITE_CONSTRAINT_UNIQUE");
        }
        if (_mockCoupons.some((c) => String(c.code || "").trim().toUpperCase().replace(/\s+/g, "") === rawCode)) {
          throw new Error("D1_ERROR: UNIQUE constraint failed: coupons.code: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_UNIQUE)");
        }

        const parseArr = (v: any) => {
          if (Array.isArray(v)) return v;
          if (typeof v === "string") {
            try {
              const p = JSON.parse(v);
              return Array.isArray(p) ? p : [];
            } catch {
              return [];
            }
          }
          return [];
        };
        const newCoupon = {
          id: parsedRow?.id ? String(parsedRow.id) : values[0] ? String(values[0]) : `cpn_${Date.now()}`,
          code: rawCode,
          name: parsedRow?.name ? String(parsedRow.name) : String(values[2] || "Coupon"),
          description: parsedRow?.description ?? null,
          discount_type: parsedRow?.discount_type || "percentage",
          discount_value: Number(parsedRow?.discount_value ?? 0),
          minimum_order_value: Number(parsedRow?.minimum_order_value ?? 0),
          maximum_discount: parsedRow?.maximum_discount !== undefined ? parsedRow.maximum_discount : null,
          usage_limit: parsedRow?.usage_limit !== undefined ? parsedRow.usage_limit : null,
          usage_per_customer: Number(parsedRow?.usage_per_customer ?? 1),
          used_count: Number(parsedRow?.used_count ?? 0),
          starts_at: parsedRow?.starts_at ?? null,
          expires_at: parsedRow?.expires_at ?? null,
          is_active: parsedRow?.is_active !== undefined ? Boolean(parsedRow.is_active === true || parsedRow.is_active === 1) : true,
          first_order_only: parsedRow?.first_order_only ? 1 : 0,
          show_to_shoppers:
            parsedRow?.show_to_shoppers === 0 || parsedRow?.show_to_shoppers === false ? 0 : 1,
          show_on_product_page:
            parsedRow?.show_on_product_page === 0 || parsedRow?.show_on_product_page === false ? 0 : 1,
          show_at_checkout:
            parsedRow?.show_at_checkout === 0 || parsedRow?.show_at_checkout === false ? 0 : 1,
          show_in_cart:
            parsedRow?.show_in_cart === 0 || parsedRow?.show_in_cart === false ? 0 : 1,
          highlight_best_offer: parsedRow?.highlight_best_offer ? 1 : 0,
          display_priority: Number(parsedRow?.display_priority ?? 0),
          department_scope: parsedRow?.department_scope || "both",
          minimum_quantity: Number(parsedRow?.minimum_quantity ?? 1),
          allow_stacking: parsedRow?.allow_stacking ? 1 : 0,
          terms_and_conditions: parsedRow?.terms_and_conditions ?? null,
          ui_bg_color: parsedRow?.ui_bg_color || "#F0FDF4",
          ui_border_color: parsedRow?.ui_border_color || "#16A34A",
          ui_text_color: parsedRow?.ui_text_color || "#14532D",
          ui_highlight_label: parsedRow?.ui_highlight_label || "BEST PRICE FOR YOU",
          ui_shine_enabled:
            parsedRow?.ui_shine_enabled === 0 || parsedRow?.ui_shine_enabled === false ? 0 : 1,
          client_request_id: reqId,
          applies_to: parsedRow?.applies_to || "all",
          product_ids: parseArr(parsedRow?.product_ids),
          category_names: parseArr(parsedRow?.category_names),
          excluded_product_ids: parseArr(parsedRow?.excluded_product_ids),
          excluded_category_names: parseArr(parsedRow?.excluded_category_names),
          deleted_at: null,
          created_at: now,
          updated_at: now,
          created_by: parsedRow?.created_by || "Admin",
        };
        _mockCoupons.unshift(newCoupon);
        return [parseJsonFields({ ...newCoupon })];
      }

      // UPDATE coupons
      if (lower.includes("update coupons")) {
        const whereIdMatch = /where\s+id\s*=\s*(?:__VAL_(\d+)__|'([^']+)')/i.exec(queryStr);
        const targetId = whereIdMatch
          ? whereIdMatch[1] !== undefined
            ? String(values[parseInt(whereIdMatch[1], 10)] || "")
            : String(whereIdMatch[2] || "")
          : values[values.length - 1]
            ? String(values[values.length - 1])
            : "";
        const target = _mockCoupons.find((c) => String(c.id) === targetId);
        if (!target) return [];

        if (lower.includes("used_count = used_count + 1")) {
          const isActive = target.is_active === true || target.is_active === 1;
          const underLimit =
            target.usage_limit === null || Number(target.used_count || 0) < Number(target.usage_limit);
          const nowMs = Date.now();
          const started = !target.starts_at || new Date(target.starts_at).getTime() <= nowMs;
          const notExpired = !target.expires_at || new Date(target.expires_at).getTime() >= nowMs;
          if (lower.includes("and (usage_limit is null") && (!isActive || !underLimit || !started || !notExpired)) {
            return [];
          }
          target.used_count = Number(target.used_count || 0) + 1;
          target.updated_at = new Date().toISOString();
          return [{ id: target.id, used_count: target.used_count }];
        }

        const setStart = lower.indexOf(" set ");
        const whereIdx = lower.indexOf(" where ", Math.max(0, setStart));
        const setSection =
          setStart >= 0 ? queryStr.slice(setStart + 5, whereIdx >= 0 ? whereIdx : queryStr.length) : queryStr;
        const assignmentRegex =
          /([a-zA-Z0-9_]+)\s*=\s*(__VAL_(\d+)__(?:::[a-z0-9_]+(?:\[\])?)?|NULL|null|NOW\(\)|now\(\)|\d+(?:\.\d+)?|true|false)/g;
        const nextValues: Record<string, any> = {};
        let m: RegExpExecArray | null;
        while ((m = assignmentRegex.exec(setSection)) !== null) {
          const field = m[1].toLowerCase();
          const tok = m[2];
          const valIdx = m[3] !== undefined ? parseInt(m[3], 10) : undefined;
          const tokLow = tok.toLowerCase();
          if (tokLow === "null") nextValues[field] = null;
          else if (tokLow === "now()") nextValues[field] = new Date().toISOString();
          else if (/^\d+(?:\.\d+)?$/.test(tokLow)) nextValues[field] = Number(tokLow);
          else if (tokLow === "true") nextValues[field] = true;
          else if (tokLow === "false") nextValues[field] = false;
          else if (valIdx !== undefined) {
            let val = values[valIdx];
            if (typeof val === "string" && (val.startsWith("[") || val.startsWith("{"))) {
              try {
                val = JSON.parse(val);
              } catch {
                /* keep string */
              }
            }
            if (
              [
                "first_order_only",
                "show_to_shoppers",
                "show_on_product_page",
                "show_at_checkout",
                "show_in_cart",
                "highlight_best_offer",
                "allow_stacking",
                "ui_shine_enabled",
              ].includes(field)
            ) {
              nextValues[field] = val === true || val === 1 || val === "1" ? 1 : 0;
            } else {
              nextValues[field] = val;
            }
          }
        }
        if (nextValues.code !== undefined) {
          const normCode = String(nextValues.code || "").trim().toUpperCase().replace(/\s+/g, "");
          if (
            _mockCoupons.some(
              (c) =>
                String(c.id) !== String(target.id) &&
                String(c.code || "").trim().toUpperCase().replace(/\s+/g, "") === normCode,
            )
          ) {
            throw new Error("D1_ERROR: UNIQUE constraint failed: coupons.code: SQLITE_CONSTRAINT_UNIQUE");
          }
          nextValues.code = normCode;
        }
        Object.assign(target, nextValues);
        target.updated_at = new Date().toISOString();
        return [parseJsonFields({ ...target })];
      }

      // SELECT / INSERT / UPDATE coupon_tier_campaigns
      if (lower.includes("coupon_tier_campaigns")) {
        if (lower.startsWith("select")) {
          return [parseJsonFields({ ..._mockTierCampaign })];
        }
        if (lower.startsWith("insert") || lower.startsWith("update")) {
          const parseMaybeJson = (v: any, fb: any[]) => {
            if (Array.isArray(v)) return v;
            if (typeof v === "string") {
              try {
                const p = JSON.parse(v);
                return Array.isArray(p) ? p : fb;
              } catch {
                return fb;
              }
            }
            return fb;
          };
          if (lower.startsWith("insert")) {
            const parsed = parseMockInsertRow(queryStr, "coupon_tier_campaigns", values);
            if (parsed && !lower.includes("do nothing")) {
              _mockTierCampaign.is_enabled = parsed.is_enabled ? 1 : 0;
              _mockTierCampaign.heading = String(parsed.heading || _mockTierCampaign.heading);
              _mockTierCampaign.auto_apply = parsed.auto_apply ? 1 : 0;
              _mockTierCampaign.show_progress_bar = parsed.show_progress_bar ? 1 : 0;
              _mockTierCampaign.allow_stacking = parsed.allow_stacking ? 1 : 0;
              _mockTierCampaign.eligible_categories = parseMaybeJson(parsed.eligible_categories, []);
              _mockTierCampaign.excluded_product_ids = parseMaybeJson(parsed.excluded_product_ids, []);
              _mockTierCampaign.tiers_json = parseMaybeJson(parsed.tiers_json, []);
              _mockTierCampaign.updated_at = new Date().toISOString();
              _mockTierCampaign.updated_by = parsed.updated_by || "Admin";
            }
          }
          if (lower.includes("do update set") || lower.startsWith("update")) {
            const setStart = lower.indexOf(" set ");
            const whereIdx = lower.indexOf(" where ", Math.max(0, setStart));
            const setSection =
              setStart >= 0 ? queryStr.slice(setStart + 5, whereIdx >= 0 ? whereIdx : queryStr.length) : queryStr;
            const assignmentRegex =
              /([a-zA-Z0-9_]+)\s*=\s*(?:excluded\.)?(__VAL_(\d+)__|NULL|null|NOW\(\)|now\(\)|0|1|true|false)/g;
            let m: RegExpExecArray | null;
            while ((m = assignmentRegex.exec(setSection)) !== null) {
              const field = m[1].toLowerCase();
              const valIdx = m[3] !== undefined ? parseInt(m[3], 10) : undefined;
              if (valIdx !== undefined) {
                const val = values[valIdx];
                if (["eligible_categories", "excluded_product_ids", "tiers_json"].includes(field)) {
                  _mockTierCampaign[field] = parseMaybeJson(val, []);
                } else if (["is_enabled", "auto_apply", "show_progress_bar", "allow_stacking"].includes(field)) {
                  _mockTierCampaign[field] = val === true || val === 1 || val === "1" ? 1 : 0;
                } else {
                  _mockTierCampaign[field] = val;
                }
              }
            }
            _mockTierCampaign.updated_at = new Date().toISOString();
          }
          return [parseJsonFields({ ..._mockTierCampaign })];
        }
      }

      // SELECT / INSERT / UPDATE coupon_popup_settings
      if (lower.includes("coupon_popup_settings")) {
        if (lower.startsWith("select")) {
          return [{ ..._mockCouponPopupSettings }];
        }
        if (lower.startsWith("insert") || lower.startsWith("update")) {
          if (lower.startsWith("insert")) {
            const parsed = parseMockInsertRow(queryStr, "coupon_popup_settings", values);
            if (parsed && !lower.includes("do nothing")) {
              Object.assign(_mockCouponPopupSettings, parsed);
              _mockCouponPopupSettings.is_enabled = parsed.is_enabled ? 1 : 0;
              _mockCouponPopupSettings.show_progress_bar =
                parsed.show_progress_bar === 0 || parsed.show_progress_bar === false ? 0 : 1;
              _mockCouponPopupSettings.show_on_mobile =
                parsed.show_on_mobile === 0 || parsed.show_on_mobile === false ? 0 : 1;
              _mockCouponPopupSettings.show_on_desktop =
                parsed.show_on_desktop === 0 || parsed.show_on_desktop === false ? 0 : 1;
              _mockCouponPopupSettings.delay_seconds = Number(parsed.delay_seconds ?? 1);
              _mockCouponPopupSettings.display_duration_seconds =
                Number(parsed.display_duration_seconds) || 5;
              _mockCouponPopupSettings.updated_at = new Date().toISOString();
              _mockCouponPopupSettings.updated_by = parsed.updated_by || "Admin";
            }
          }
          if (lower.includes("do update set") || lower.startsWith("update")) {
            const setStart = lower.indexOf(" set ");
            const whereIdx = lower.indexOf(" where ", Math.max(0, setStart));
            const setSection =
              setStart >= 0
                ? queryStr.slice(setStart + 5, whereIdx >= 0 ? whereIdx : queryStr.length)
                : queryStr;
            const assignmentRegex =
              /([a-zA-Z0-9_]+)\s*=\s*(?:excluded\.)?(__VAL_(\d+)__|NULL|null|NOW\(\)|now\(\)|0|1|true|false)/g;
            let m: RegExpExecArray | null;
            while ((m = assignmentRegex.exec(setSection)) !== null) {
              const field = m[1].toLowerCase();
              const tokLow = m[2].toLowerCase();
              const valIdx = m[3] !== undefined ? parseInt(m[3], 10) : undefined;
              if (tokLow === "null") {
                _mockCouponPopupSettings[field] = null;
              } else if (tokLow === "now()") {
                _mockCouponPopupSettings[field] = new Date().toISOString();
              } else if (valIdx !== undefined) {
                const val = values[valIdx];
                if (
                  field === "is_enabled" ||
                  field === "show_progress_bar" ||
                  field === "show_on_mobile" ||
                  field === "show_on_desktop"
                ) {
                  _mockCouponPopupSettings[field] = val === true || val === 1 || val === "1" ? 1 : 0;
                } else if (field === "display_duration_seconds") {
                  _mockCouponPopupSettings[field] = Number(val) || 5;
                } else if (field === "delay_seconds") {
                  _mockCouponPopupSettings[field] = Number(val) || 0;
                } else {
                  _mockCouponPopupSettings[field] = val;
                }
              }
            }
            _mockCouponPopupSettings.updated_at = new Date().toISOString();
          }
          return [{ ..._mockCouponPopupSettings }];
        }
      }

      // coupon_popup_events
      if (lower.includes("coupon_popup_events")) {
        if (lower.startsWith("delete")) {
          const couponMatch = /coupon_id\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
          if (couponMatch) {
            const targetCid = String(values[parseInt(couponMatch[1], 10)] || "");
            for (let i = _mockCouponPopupEvents.length - 1; i >= 0; i--) {
              if (String(_mockCouponPopupEvents[i].coupon_id || "") === targetCid) {
                _mockCouponPopupEvents.splice(i, 1);
              }
            }
          }
          return [];
        }
        if (lower.startsWith("insert")) {
          const parsed = parseMockInsertRow(queryStr, "coupon_popup_events", values);
          if (parsed) {
            _mockCouponPopupEvents.unshift({
              ...parsed,
              created_at: parsed.created_at || new Date().toISOString(),
            });
          }
          return [];
        }
        if (lower.startsWith("select")) {
          let filtered = [..._mockCouponPopupEvents];
          const couponMatch = /coupon_id\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
          if (couponMatch) {
            const targetCid = String(values[parseInt(couponMatch[1], 10)] || "");
            filtered = filtered.filter((e) => String(e.coupon_id || "") === targetCid);
          }
          if (lower.includes("group by event_type") || lower.includes("count(*)")) {
            const map = new Map<string, number>();
            for (const ev of filtered) {
              map.set(ev.event_type, (map.get(ev.event_type) || 0) + 1);
            }
            return Array.from(map.entries()).map(([event_type, count]) => ({ event_type, count }));
          }
          return filtered;
        }
      }

      // bag_recommendation_settings
      if (lower.includes("bag_recommendation_settings")) {
        if (lower.startsWith("select")) {
          return [{ ..._mockBagRecommendationSettings }];
        }
        if (lower.startsWith("insert") || lower.startsWith("update")) {
          if (lower.startsWith("insert") && !lower.includes("do nothing")) {
            const parsed = parseMockInsertRow(queryStr, "bag_recommendation_settings", values);
            if (parsed) Object.assign(_mockBagRecommendationSettings, parsed);
          }
          if (lower.includes("do update set") || lower.startsWith("update")) {
            const setStart = lower.indexOf(" set ");
            const whereIdx = lower.indexOf(" where ", Math.max(0, setStart));
            const setSection =
              setStart >= 0
                ? queryStr.slice(setStart + 5, whereIdx >= 0 ? whereIdx : queryStr.length)
                : queryStr;
            const assignmentRegex =
              /([a-zA-Z0-9_]+)\s*=\s*(?:excluded\.)?(__VAL_(\d+)__|NULL|null|NOW\(\)|now\(\)|0|1|true|false)/g;
            let m: RegExpExecArray | null;
            while ((m = assignmentRegex.exec(setSection)) !== null) {
              const field = m[1].toLowerCase();
              const tokLow = m[2].toLowerCase();
              const valIdx = m[3] !== undefined ? parseInt(m[3], 10) : undefined;
              if (tokLow === "null") {
                _mockBagRecommendationSettings[field] = null;
              } else if (tokLow === "now()") {
                _mockBagRecommendationSettings[field] = new Date().toISOString();
              } else if (valIdx !== undefined) {
                const val = values[valIdx];
                if (
                  field === "enable_empty_bag_recommendations" ||
                  field === "enable_cross_selling" ||
                  field === "enable_quick_add"
                ) {
                  _mockBagRecommendationSettings[field] =
                    val === true || val === 1 || val === "1" ? 1 : 0;
                } else if (field === "max_products") {
                  _mockBagRecommendationSettings[field] = Number(val) || 8;
                } else {
                  _mockBagRecommendationSettings[field] = val;
                }
              }
            }
            _mockBagRecommendationSettings.updated_at = new Date().toISOString();
          }
          return [{ ..._mockBagRecommendationSettings }];
        }
      }

      // bag_category_rules
      if (lower.includes("bag_category_rules")) {
        if (lower.startsWith("delete")) {
          const idMatch = /id\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
          const tid = idMatch ? String(values[parseInt(idMatch[1], 10)] || "") : "";
          for (let i = _mockBagCategoryRules.length - 1; i >= 0; i--) {
            if (_mockBagCategoryRules[i].id === tid) _mockBagCategoryRules.splice(i, 1);
          }
          return [];
        }
        if (lower.startsWith("insert")) {
          const parsed = parseMockInsertRow(queryStr, "bag_category_rules", values);
          if (parsed && !lower.includes("do nothing")) {
            const idx = _mockBagCategoryRules.findIndex((r) => r.id === parsed.id);
            const row = {
              ...parsed,
              priority: Number(parsed.priority ?? 10),
              is_active: parsed.is_active === 0 || parsed.is_active === false ? 0 : 1,
              updated_at: new Date().toISOString(),
            };
            if (idx >= 0) _mockBagCategoryRules[idx] = { ..._mockBagCategoryRules[idx], ...row };
            else _mockBagCategoryRules.push({ ...row, created_at: new Date().toISOString() });
          }
          return [];
        }
        if (lower.startsWith("update")) {
          const whereIdx = lower.indexOf(" where ");
          const whereSection = whereIdx >= 0 ? queryStr.slice(whereIdx) : "";
          const idMatch = /id\s*=\s*__VAL_(\d+)__/i.exec(whereSection);
          const tid = idMatch ? String(values[parseInt(idMatch[1], 10)] || "") : "";
          const rule = _mockBagCategoryRules.find((r) => r.id === tid);
          if (rule) {
            const assignRe = /([a-zA-Z0-9_]+)\s*=\s*(__VAL_(\d+)__|NULL|null|NOW\(\)|now\(\)|0|1)/g;
            const body = queryStr.slice(0, whereIdx >= 0 ? whereIdx : queryStr.length);
            let m: RegExpExecArray | null;
            while ((m = assignRe.exec(body)) !== null) {
              const field = m[1].toLowerCase();
              const valIdx = m[3] !== undefined ? parseInt(m[3], 10) : undefined;
              if (m[2].toLowerCase() === "now()") rule[field] = new Date().toISOString();
              else if (valIdx !== undefined) {
                if (field === "is_active") rule[field] = values[valIdx] ? 1 : 0;
                else if (field === "priority") rule[field] = Number(values[valIdx]) || 10;
                else rule[field] = values[valIdx];
              }
            }
            rule.updated_at = new Date().toISOString();
          }
          return rule ? [{ ...rule }] : [];
        }
        if (lower.startsWith("select")) {
          let rows = [..._mockBagCategoryRules];
          if (lower.includes("is_active = 1")) rows = rows.filter((r) => Number(r.is_active) === 1);
          return rows.sort((a, b) => Number(a.priority) - Number(b.priority));
        }
      }

      // recommendation_events
      if (lower.includes("recommendation_events")) {
        if (lower.startsWith("delete")) {
          const ordMatch = /order_id\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
          if (ordMatch) {
            const tid = String(values[parseInt(ordMatch[1], 10)] || "");
            for (let i = _mockRecommendationEvents.length - 1; i >= 0; i--) {
              if (String(_mockRecommendationEvents[i].order_id || "") === tid) {
                _mockRecommendationEvents.splice(i, 1);
              }
            }
          }
          return [];
        }
        if (lower.startsWith("insert")) {
          const parsed = parseMockInsertRow(queryStr, "recommendation_events", values);
          if (parsed) {
            _mockRecommendationEvents.unshift({
              ...parsed,
              revenue_amount: Number(parsed.revenue_amount || 0),
              quantity: Number(parsed.quantity || 1),
              created_at: parsed.created_at || new Date().toISOString(),
            });
          }
          return [];
        }
        if (lower.startsWith("select")) {
          let filtered = [..._mockRecommendationEvents];
          const ordMatch = /order_id\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
          if (ordMatch) {
            const tid = String(values[parseInt(ordMatch[1], 10)] || "");
            filtered = filtered.filter((ev) => String(ev.order_id || "") === tid);
          }
          if (lower.includes("event_type = 'purchased'")) {
            filtered = filtered.filter((ev) => String(ev.event_type) === "purchased");
          }
          if (lower.includes("group by event_type")) {
            const map = new Map<string, { event_type: string; count: number; total_revenue: number }>();
            for (const ev of filtered) {
              if (!map.has(ev.event_type)) {
                map.set(ev.event_type, { event_type: ev.event_type, count: 0, total_revenue: 0 });
              }
              const entry = map.get(ev.event_type)!;
              entry.count += 1;
              entry.total_revenue += Number(ev.revenue_amount || 0);
            }
            return Array.from(map.values());
          }
          if (lower.includes("group by product_id")) {
            const map = new Map<string, { product_id: string; clicks: number; cart_adds: number; purchases: number; revenue: number }>();
            for (const ev of filtered) {
              if (!ev.product_id) continue;
              const pid = String(ev.product_id);
              if (!map.has(pid)) map.set(pid, { product_id: pid, clicks: 0, cart_adds: 0, purchases: 0, revenue: 0 });
              const entry = map.get(pid)!;
              if (ev.event_type === "click" || ev.event_type === "quick_add_click") entry.clicks += 1;
              if (ev.event_type === "added_to_cart") entry.cart_adds += 1;
              if (ev.event_type === "purchased") {
                entry.purchases += 1;
                entry.revenue += Number(ev.revenue_amount || 0);
              }
            }
            return Array.from(map.values());
          }
          return filtered;
        }
      }

      // DELETE FROM coupons
      if (lower.includes("delete from coupons")) {
        const quotedIds = Array.from(queryStr.matchAll(/'([^']+)'/g)).map((m) => String(m[1]).trim());
        const idsToDelete = new Set([
          ...values.flatMap((v) => (Array.isArray(v) ? v : [v])).map((v) => String(v || "").trim()),
          ...quotedIds,
        ]);
        for (let i = _mockCoupons.length - 1; i >= 0; i--) {
          const id = String(_mockCoupons[i].id || "");
          if (idsToDelete.has(id)) {
            _mockCoupons.splice(i, 1);
          }
        }
        return [];
      }

      // SELECT / INSERT from coupon_usage
      if (lower.includes("from coupon_usage")) {
        if (lower.includes("sum(discount_amount)")) {
          const total = _mockCouponUsage.reduce((s, r) => s + Number(r.discount_amount || 0), 0);
          return [{ total_discount: total }];
        }
        let filtered = [..._mockCouponUsage];
        const ordMatch = /order_id\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
        if (ordMatch) {
          const ordId = String(values[parseInt(ordMatch[1], 10)] || "");
          filtered = filtered.filter((u) => String(u.order_id) === ordId);
        }
        const usageIdMatch = /\bid\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
        if (usageIdMatch) {
          const uId = String(values[parseInt(usageIdMatch[1], 10)] || "");
          filtered = filtered.filter((u) => String(u.id) === uId);
        }
        const cpnMatch = /coupon_id\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
        if (cpnMatch) {
          const cpnId = String(values[parseInt(cpnMatch[1], 10)] || "");
          filtered = filtered.filter((u) => String(u.coupon_id) === cpnId);
        }
        const emailMatch = /lower\(customer_email\)\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
        const custMatch = /customer_id\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
        if (emailMatch && custMatch && lower.includes(" or ")) {
          const eVal = String(values[parseInt(emailMatch[1], 10)] || "").toLowerCase();
          const cVal = String(values[parseInt(custMatch[1], 10)] || "");
          filtered = filtered.filter(
            (u) => String(u.customer_email || "").toLowerCase() === eVal || String(u.customer_id || "") === cVal,
          );
        } else if (emailMatch) {
          const eVal = String(values[parseInt(emailMatch[1], 10)] || "").toLowerCase();
          filtered = filtered.filter((u) => String(u.customer_email || "").toLowerCase() === eVal);
        } else if (custMatch) {
          const cVal = String(values[parseInt(custMatch[1], 10)] || "");
          filtered = filtered.filter((u) => String(u.customer_id || "") === cVal);
        }
        if (lower.includes("group by coupon_id")) {
          const byCpn = new Map<string, number>();
          for (const u of filtered) {
            const cid = String(u.coupon_id || "");
            byCpn.set(cid, (byCpn.get(cid) || 0) + 1);
          }
          return Array.from(byCpn.entries()).map(([coupon_id, count]) => ({ coupon_id, count }));
        }
        if (lower.includes("count(*)")) {
          return [{ count: filtered.length }];
        }
        return filtered
          .map((u) => {
            const ord = _mockOrders.find((o) => String(o.id) === String(u.order_id));
            return {
              ...u,
              order_number: ord?.order_number || u.order_id,
              order_date: ord?.created_at || u.used_at,
              total_amount: ord?.total_amount ?? u.order_amount,
              order_status: ord?.status || "Confirmed",
              shipping_name: ord?.shipping_name || "Customer",
            };
          })
          .sort((a, b) => new Date(b.used_at || 0).getTime() - new Date(a.used_at || 0).getTime());
      }

      if (lower.includes("insert into coupon_usage")) {
        const parsedRow = parseMockInsertRow(queryStr, "coupon_usage", values);
        const recId = String(parsedRow?.id || values[0] || `usg_${Date.now()}`);
        if (lower.includes("do nothing") && _mockCouponUsage.some((u) => String(u.id) === recId)) {
          return [];
        }
        const rec = {
          id: recId,
          coupon_id: parsedRow?.coupon_id || values[1] || "",
          order_id: parsedRow?.order_id || values[2] || "",
          customer_id: parsedRow?.customer_id ?? values[3] ?? null,
          customer_email: String(parsedRow?.customer_email || values[4] || "").toLowerCase(),
          coupon_code: String(parsedRow?.coupon_code || values[5] || ""),
          discount_amount: Number(parsedRow?.discount_amount ?? values[6] ?? 0),
          order_amount: Number(parsedRow?.order_amount ?? values[7] ?? 0),
          used_at: new Date().toISOString(),
        };
        _mockCouponUsage.unshift(rec);
        return [rec];
      }

      // SELECT from orders
      if (lower.includes("from orders") && !lower.includes("from reviews") && !lower.includes("delete from")) {
        const applyOrderDeleteFilter = (rows: any[]) => {
          if (lower.includes("deleted_at is not null")) {
            return rows.filter((o) => Boolean(o.deleted_at));
          }
          if (lower.includes("deleted_at is null")) {
            return rows.filter((o) => !o.deleted_at);
          }
          return rows;
        };
        const scopedOrders = applyOrderDeleteFilter(_mockOrders);

        if (lower.includes("count(*)") && (lower.includes("total_sales") || lower.includes("sales_today") || lower.includes("total_orders"))) {
          const validOrders = scopedOrders.filter((o) => !["Cancelled", "Returned", "Refunded"].includes(o.status));
          const totalSales = validOrders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
          return [
            {
              total_orders: scopedOrders.length,
              total_sales: totalSales,
              sales_today: Math.round(totalSales * 0.25),
              sales_month: totalSales,
              revenue_orders_count: validOrders.length,
              total_customers: _mockProfiles.length,
              total_products: _mockProducts.length,
            },
          ];
        }
        if (lower.includes("status, count(*)") || lower.includes("count(*) as count from orders group by status")) {
          const map = new Map<string, number>();
          for (const o of scopedOrders) {
            map.set(o.status, (map.get(o.status) || 0) + 1);
          }
          return Array.from(map.entries()).map(([status, count]) => ({ status, count }));
        }
        if (lower.includes("payment_status, count(*)") || lower.includes("count(*) as count from orders group by payment_status")) {
          const map = new Map<string, number>();
          for (const o of scopedOrders) {
            map.set(o.payment_status, (map.get(o.payment_status) || 0) + 1);
          }
          return Array.from(map.entries()).map(([payment_status, count]) => ({ payment_status, count }));
        }
        if (lower.includes("substr(created_at") || lower.includes("group by substr(created_at")) {
          const dayMap = new Map<string, { date: string; revenue: number; orders: number }>();
          for (const o of scopedOrders) {
            const d = (o.created_at ? new Date(o.created_at).toISOString() : new Date().toISOString()).slice(0, 10);
            if (!dayMap.has(d)) dayMap.set(d, { date: d, revenue: 0, orders: 0 });
            if (!["Cancelled", "Returned", "Refunded"].includes(o.status)) {
              dayMap.get(d)!.revenue += Number(o.total_amount || 0);
            }
            dayMap.get(d)!.orders += 1;
          }
          return Array.from(dayMap.values());
        }
        if (lower.includes("count(*)")) {
          const emailMatch = /lower\(shipping_email\)\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
          const userMatch = /user_id\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
          const discCodeMatch = /discount_code[^=]*=\s*(?:upper\(trim\()?\s*__VAL_(\d+)__/i.exec(queryStr);
          let matching = [...scopedOrders];
          if (discCodeMatch) {
            const codeVal = String(values[parseInt(discCodeMatch[1], 10)] || "").trim().toUpperCase();
            matching = matching.filter(
              (o) => String(o.discount_code || "").trim().toUpperCase() === codeVal,
            );
          }
          if (emailMatch || userMatch) {
            const eVal = emailMatch ? String(values[parseInt(emailMatch[1], 10)] || "").toLowerCase() : "";
            const uVal = userMatch ? String(values[parseInt(userMatch[1], 10)] || "") : "";
            matching = matching.filter((o) => {
              const matchEmail = eVal && String(o.shipping_email || "").toLowerCase() === eVal;
              const matchUser = uVal && String(o.user_id || "") === uVal;
              return matchEmail || matchUser;
            });
          }
          if (lower.includes("'cancelled'")) {
            matching = matching.filter(
              (o) =>
                !["Cancelled", "Returned", "Refunded"].includes(String(o.status || "")) &&
                (discCodeMatch ||
                  String(o.payment_status || "") === "Paid" ||
                  String(o.payment_method || "").toUpperCase() === "COD" ||
                  String(o.status || "") !== "Pending"),
            );
          }
          return [{ count: matching.length }];
        }
        if (lower.includes("where id =") || lower.includes("where id::text =")) {
          const idMatch = /where\s+id(?:::text)?\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
          const idVal = idMatch ? String(values[parseInt(idMatch[1], 10)] || "") : values[0] ? String(values[0]) : "";
          const found = scopedOrders.find((o) => String(o.id) === idVal);
          return found ? [{ ...found }] : [];
        }
        return [...scopedOrders];
      }

      // INSERT INTO order_items (must precede insert into orders check!)
      if (lower.includes("insert into order_items")) {
        const parsedRow = parseMockInsertRow(queryStr, "order_items", values);
        const now = new Date().toISOString();
        const itemRow = {
          id: parsedRow?.id || `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          order_id: parsedRow?.order_id || "",
          product_id: parsedRow?.product_id || null,
          variant_id: parsedRow?.variant_id || null,
          design_submission_id: parsedRow?.design_submission_id || null,
          product_name: parsedRow?.product_name || "",
          product_image: parsedRow?.product_image || null,
          quantity: Number(parsedRow?.quantity ?? 1),
          price: Number(parsedRow?.price ?? 0),
          selected_size: parsedRow?.selected_size || null,
          selected_color: parsedRow?.selected_color || null,
          subtotal: Number(parsedRow?.subtotal ?? 0),
          recommended_source: parsedRow?.recommended_source || null,
          created_at: now,
        };
        _mockOrderItems.push(itemRow);
        return [itemRow];
      }

      // INSERT INTO orders (mock persistence for end-to-end tests)
      if (lower.includes("insert into orders")) {
        const parsedRow = parseMockInsertRow(queryStr, "orders", values);
        const now = new Date().toISOString();
        const ord = {
          id: parsedRow?.id || `ord_${Date.now()}`,
          user_id: parsedRow?.user_id ?? null,
          order_number: parsedRow?.order_number || `RIO-${Date.now().toString(36).toUpperCase()}`,
          subtotal: Number(parsedRow?.subtotal ?? 0),
          discount_amount: Number(parsedRow?.discount_amount ?? 0),
          discount_code: parsedRow?.discount_code ?? null,
          coupon_id: parsedRow?.coupon_id ?? null,
          discount_type: parsedRow?.discount_type ?? null,
          discount_value: parsedRow?.discount_value ?? null,
          eligible_amount: parsedRow?.eligible_amount ?? null,
          original_subtotal: parsedRow?.original_subtotal ?? null,
          final_subtotal: parsedRow?.final_subtotal ?? null,
          shipping_charge: Number(parsedRow?.shipping_charge ?? 0),
          tax_amount: Number(parsedRow?.tax_amount ?? 0),
          total_amount: Number(parsedRow?.total_amount ?? 0),
          currency: parsedRow?.currency || "INR",
          status: parsedRow?.status || "Pending",
          payment_status: parsedRow?.payment_status || "Pending",
          payment_method: parsedRow?.payment_method || "COD",
          stock_state: parsedRow?.stock_state || "Pending",
          razorpay_order_id: parsedRow?.razorpay_order_id ?? null,
          payment_gateway: parsedRow?.payment_gateway ?? null,
          shipping_name: parsedRow?.shipping_name || "",
          shipping_email: parsedRow?.shipping_email || "",
          shipping_phone: parsedRow?.shipping_phone || "",
          shipping_address: parsedRow?.shipping_address || "",
          billing_address: parsedRow?.shipping_address || "",
          deleted_at: null,
          deleted_by: null,
          deleted_reason: null,
          created_at: now,
          updated_at: now,
        };
        _mockOrders.unshift(ord);
        return [ord];
      }

      // UPDATE orders (status, tracking, soft delete & restore)
      if (lower.startsWith("update orders")) {
        const whereIdx = lower.indexOf(" where ");
        const setSection = queryStr.slice(0, whereIdx >= 0 ? whereIdx : queryStr.length);
        const whereSection = whereIdx >= 0 ? queryStr.slice(whereIdx) : "";
        const idMatch = /id(?:::text)?\s*=\s*__VAL_(\d+)__/i.exec(whereSection);
        const anyMatch = /= ANY\(__VAL_(\d+)__/i.exec(whereSection);
        const targetIds = new Set<string>();
        if (idMatch) {
          const val = values[parseInt(idMatch[1], 10)];
          if (val != null) targetIds.add(String(val));
        } else if (anyMatch) {
          const arr = values[parseInt(anyMatch[1], 10)];
          if (Array.isArray(arr)) {
            for (const x of arr) targetIds.add(String(x));
          }
        } else if (values.length > 0) {
          targetIds.add(String(values[values.length - 1]));
        }

        const updated: any[] = [];
        for (const o of _mockOrders) {
          if (targetIds.size > 0 && !targetIds.has(String(o.id))) continue;
          if (lower.includes("and deleted_at is null") && o.deleted_at) continue;
          if (lower.includes("and deleted_at is not null") && !o.deleted_at) continue;
          const setStart = setSection.toLowerCase().indexOf(" set ");
          const body = setStart >= 0 ? setSection.slice(setStart + 5) : setSection;
          const assignRe =
            /([a-zA-Z0-9_]+)\s*=\s*(?:COALESCE\(\s*)?(__VAL_(\d+)__|NULL|null|NOW\(\)|now\(\)|CURRENT_TIMESTAMP|current_timestamp|'[^']*')/g;
          let m: RegExpExecArray | null;
          while ((m = assignRe.exec(body)) !== null) {
            const field = m[1].toLowerCase();
            const tok = m[2];
            const tokLow = tok.toLowerCase();
            const valIdx = m[3] !== undefined ? parseInt(m[3], 10) : undefined;
            if (tokLow === "null") {
              o[field] = null;
            } else if (tokLow === "now()" || tokLow === "current_timestamp") {
              o[field] = new Date().toISOString();
            } else if (tok.startsWith("'") && tok.endsWith("'")) {
              o[field] = tok.slice(1, -1);
            } else if (valIdx !== undefined) {
              o[field] = values[valIdx];
            }
          }
          o.updated_at = new Date().toISOString();
          updated.push({ ...o });
        }
        return updated;
      }

      // DELETE FROM orders
      if (lower.includes("delete from orders")) {
        const idMatch = /where\s+id(?:::text)?\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
        const targetId = idMatch ? String(values[parseInt(idMatch[1], 10)] || "") : values[0] ? String(values[0]) : "";
        const deleted: any[] = [];
        for (let i = _mockOrders.length - 1; i >= 0; i--) {
          if (String(_mockOrders[i].id) === targetId) {
            deleted.push(_mockOrders[i]);
            _mockOrders.splice(i, 1);
          }
        }
        return deleted;
      }

      // DELETE FROM order_items
      if (lower.includes("delete from order_items")) {
        const idMatch = /order_id(?:::text)?\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
        const targetOrderId = idMatch ? String(values[parseInt(idMatch[1], 10)] || "") : values[0] ? String(values[0]) : "";
        for (let i = _mockOrderItems.length - 1; i >= 0; i--) {
          if (String(_mockOrderItems[i].order_id) === targetOrderId) {
            _mockOrderItems.splice(i, 1);
          }
        }
        return [];
      }

      // SELECT from order_items
      if (lower.includes("from order_items") && !lower.includes("from reviews")) {
        const activeOrderIds = new Set(
          _mockOrders
            .filter(
              (o) =>
                !o.deleted_at &&
                !["Cancelled", "Returned", "Refunded"].includes(String(o.status || "")),
            )
            .map((o) => String(o.id)),
        );
        if (lower.includes("order_count") && lower.includes("recommended_source is not null")) {
          const attributedOrders = new Map<string, number>();
          let totalAttributedRevenue = 0;
          for (const oi of _mockOrderItems) {
            if (!oi.recommended_source || !activeOrderIds.has(String(oi.order_id))) continue;
            const rev = Number(oi.subtotal ?? Number(oi.price || 0) * Number(oi.quantity || 1));
            totalAttributedRevenue += rev;
            attributedOrders.set(
              String(oi.order_id),
              (attributedOrders.get(String(oi.order_id)) || 0) + rev,
            );
          }
          return [
            {
              order_count: attributedOrders.size,
              attributed_revenue: totalAttributedRevenue,
            },
          ];
        }
        if (lower.includes("where order_id =")) {
          const ordMatch = /order_id(?:::text)?\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
          const tid = ordMatch ? String(values[parseInt(ordMatch[1], 10)] || "") : "";
          let list = _mockOrderItems.filter((oi) => String(oi.order_id) === tid);
          if (lower.includes("recommended_source is not null")) {
            list = list.filter((oi) => Boolean(oi.recommended_source));
          }
          return list;
        }
        if (lower.includes("product_name") || lower.includes("group by oi.product_name") || lower.includes("group by product_name")) {
          const prodMap = new Map<string, { name: string; units: number; revenue: number }>();
          for (const oi of _mockOrderItems) {
            const name = oi.product_name || "Streetwear Tee";
            if (!prodMap.has(name)) prodMap.set(name, { name, units: 0, revenue: 0 });
            prodMap.get(name)!.units += Number(oi.quantity || 1);
            prodMap.get(name)!.revenue += Number(oi.subtotal || oi.price || 0);
          }
          return Array.from(prodMap.values());
        }
        if (
          lower.includes("group by product_id") ||
          lower.includes("group by oi.product_id") ||
          lower.includes("sum(quantity) as sold_qty") ||
          lower.includes("sum(oi.quantity) as sold_qty")
        ) {
          const prodMap = new Map<string, { product_id: string; sold_qty: number }>();
          for (const oi of _mockOrderItems) {
            if (lower.includes("join orders") && !activeOrderIds.has(String(oi.order_id))) continue;
            const pid = String(oi.product_id || "");
            if (!prodMap.has(pid)) prodMap.set(pid, { product_id: pid, sold_qty: 0 });
            prodMap.get(pid)!.sold_qty += Number(oi.quantity || 1);
          }
          return Array.from(prodMap.values());
        }
        return [..._mockOrderItems];
      }

      // SELECT from reviews
      if (lower.includes("from reviews") && !lower.includes("delete from")) {
        if (lower.startsWith("select count") || lower.includes("count(*)")) {
          return [{ count: _mockReviews.length }];
        }

        let results = _mockReviews.map((r) => {
          const prod = _mockProducts.find(
            (p) => String(p.id) === String(r.product_id) || String(p.slug) === String(r.product_id),
          );
          const prof = _mockProfiles.find((u) => String(u.id) === String(r.user_id));
          return {
            ...r,
            review: r.content ?? r.review ?? "",
            verified_purchase: Boolean(r.is_verified_buyer),
            matched_product_id: prod?.id || null,
            product_name: prod?.name || null,
            product_slug: prod?.slug || null,
            product_images: prod?.images || [],
            customer_email: prof?.email || null,
            customer_name: prof?.full_name || r.author_name || null,
            matched_order_id: null,
          };
        });

        // Filter by user_id
        if (lower.includes("user_id =") || lower.includes("r.user_id =")) {
          const uVal = values.find((v) => typeof v === "string" && (v.startsWith("usr_") || v.includes("@") || v.length > 10));
          if (uVal) {
            results = results.filter((r) => String(r.user_id) === String(uVal));
          }
        }

        // Filter by id
        if (lower.includes("where id =") || lower.includes("where r.id =")) {
          const idVal = values.find((v) => typeof v === "string" && v.startsWith("rev_"));
          if (idVal) {
            return results.filter((r) => String(r.id) === String(idVal));
          }
        }

        // Filter by product_id
        if (lower.includes("product_id =") || lower.includes("r.product_id =")) {
          const pVal = values.find((v) => typeof v === "string" && (v.startsWith("prod-") || v.includes("tee") || v.length > 3));
          if (pVal) {
            const pValStr = String(pVal).toLowerCase();
            const matchedProd = _mockProducts.find(
              (p) => String(p.id).toLowerCase() === pValStr || String(p.slug).toLowerCase() === pValStr,
            );
            results = results.filter((r) => {
              const rPid = String(r.product_id).toLowerCase();
              return rPid === pValStr || (matchedProd && rPid === String(matchedProd.id).toLowerCase());
            });
          }
        }

        // Filter by approved status
        if (lower.includes("status = 'approved'") || lower.includes("status = 'approved'")) {
          results = results.filter(
            (r) => String(r.status).toLowerCase() === "approved",
          );
        }

        // Filter by is_sample
        if (lower.includes("is_sample = 0") || lower.includes("is_sample is null") || lower.includes("is_sample = false")) {
          results = results.filter((r) => !r.is_sample);
        }

        results.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
        return results;
      }

      // INSERT INTO reviews
      if (lower.includes("insert into reviews")) {
        const colMatch = queryStr.match(/insert\s+into\s+reviews\s*\(([^)]+)\)/i);
        let colNames: string[] = [];
        if (colMatch && colMatch[1]) {
          colNames = colMatch[1].split(",").map((c) => c.trim().toLowerCase());
        }

        const getVal = (name: string, fallbackIdx: number) => {
          if (colNames.length > 0) {
            const idx = colNames.indexOf(name.toLowerCase());
            if (idx !== -1 && idx < values.length) return values[idx];
          }
          return values[fallbackIdx];
        };

        const id = getVal("id", 0) ? String(getVal("id", 0)) : `rev_${Date.now()}`;
        const productId = getVal("product_id", 1) ? String(getVal("product_id", 1)) : "";
        const userId = getVal("user_id", 2) ? String(getVal("user_id", 2)) : null;
        const authorName = getVal("author_name", 3) ? String(getVal("author_name", 3)) : "Customer";
        const rating = Number(getVal("rating", 4)) || 5;
        const title = getVal("title", 5) ? String(getVal("title", 5)) : null;
        const content = getVal("content", 6) ? String(getVal("content", 6)) : "";
        const rawImages = getVal("images", 7);
        let images: any[] = [];
        try {
          images = typeof rawImages === "string" ? JSON.parse(rawImages) : (Array.isArray(rawImages) ? rawImages : []);
        } catch {
          images = [];
        }
        const isVerifiedBuyer = Boolean(getVal("is_verified_buyer", 8));
        const status = getVal("status", 9) ? String(getVal("status", 9)) : "approved";
        const adminNote = getVal("admin_note", 10) ? String(getVal("admin_note", 10)) : null;
        const isSample = Boolean(getVal("is_sample", 11));
        const createdAt = getVal("created_at", 12) ? String(getVal("created_at", 12)) : new Date().toISOString();
        const updatedAt = getVal("updated_at", 13) ? String(getVal("updated_at", 13)) : new Date().toISOString();

        const existingIdx = _mockReviews.findIndex((r) => r.id === id);
        const item = {
          id,
          product_id: productId,
          user_id: userId,
          author_name: authorName,
          rating,
          title,
          content,
          is_verified_buyer: isVerifiedBuyer ? 1 : 0,
          status,
          images,
          admin_note: adminNote,
          is_sample: isSample ? 1 : 0,
          created_at: createdAt,
          updated_at: updatedAt,
        };
        if (existingIdx !== -1) {
          _mockReviews[existingIdx] = item;
        } else {
          _mockReviews.push(item);
        }
        return [{ id }];
      }

      // UPDATE reviews
      if (lower.includes("update reviews")) {
        const revId =
          values.find((v) => typeof v === "string" && (v.startsWith("rev_") || v.startsWith("rev-"))) ||
          (typeof values[values.length - 1] === "string" ? values[values.length - 1] : null);
        if (revId) {
          const rev = _mockReviews.find((r) => r.id === revId);
          if (rev) {
            const statusMatch = queryStr.match(/status\s*=\s*'([^']+)'/i);
            if (statusMatch) {
              rev.status = statusMatch[1].toLowerCase();
            } else if (lower.includes("status =")) {
              const statusVal = values.find((v) => ["approved", "pending", "rejected", "hidden"].includes(String(v).toLowerCase()));
              if (statusVal) rev.status = String(statusVal).toLowerCase();
            }

            const noteMatch = queryStr.match(/admin_note\s*=\s*'([^']+)'/i);
            if (noteMatch) {
              rev.admin_note = noteMatch[1];
            } else if (lower.includes("admin_note =")) {
              const noteVal = values.find((v) => typeof v === "string" && !v.startsWith("rev_") && !["approved", "pending", "rejected", "hidden"].includes(v.toLowerCase()));
              if (noteVal !== undefined) rev.admin_note = noteVal;
            }

            if (lower.includes("rating =")) {
              const ratVal = values.find((v) => typeof v === "number" && v >= 1 && v <= 5);
              if (ratVal !== undefined) rev.rating = ratVal;
            }
            const titleMatch = queryStr.match(/title\s*=\s*'([^']+)'/i);
            if (titleMatch) {
              rev.title = titleMatch[1];
            } else if (lower.includes("title =")) {
              const titleVal = values.find((v) => typeof v === "string" && !v.startsWith("rev_") && !["approved", "pending", "rejected", "hidden"].includes(v.toLowerCase()));
              if (titleVal !== undefined) rev.title = titleVal;
            }

            const contentMatch = queryStr.match(/content\s*=\s*'([^']+)'/i);
            if (contentMatch) {
              rev.content = contentMatch[1];
            } else if (lower.includes("content =")) {
              const contentVal = values.find((v) => typeof v === "string" && !v.startsWith("rev_") && !["approved", "pending", "rejected", "hidden"].includes(v.toLowerCase()));
              if (contentVal !== undefined) rev.content = contentVal;
            }
            if (lower.includes("is_verified_buyer =")) {
              const verVal = values.find((v) => typeof v === "number" && (v === 0 || v === 1));
              if (verVal !== undefined) rev.is_verified_buyer = verVal;
            }
            rev.updated_at = new Date().toISOString();
            return [rev];
          }
        }
        return [];
      }

      // DELETE FROM reviews
      if (lower.includes("delete from reviews")) {
        const idMatch = queryStr.match(/where\s+(?:r\.)?id\s*=\s*'([^']+)'/i);
        const revId =
          (idMatch && idMatch[1]) ||
          values.find((v) => typeof v === "string" && (v.startsWith("rev_") || v.startsWith("rev-"))) ||
          (typeof values[values.length - 1] === "string" ? values[values.length - 1] : null);
        if (revId) {
          const idx = _mockReviews.findIndex((r) => String(r.id) === String(revId));
          if (idx !== -1) {
            _mockReviews.splice(idx, 1);
            return [{ id: revId }];
          }
        }
        return [];
      }

      // SELECT from invoices
      if (lower.includes("from invoices")) {
        if (lower.includes("where order_id =") || lower.includes("where order_id::text =")) {
          const oId = values[0] ? String(values[0]) : "";
          const found = _mockInvoices.find((inv) => inv.order_id === oId);
          return found ? [parseJsonFields(found)] : [];
        }
        return _mockInvoices.map((inv) => parseJsonFields(inv));
      }

      // INSERT INTO invoices
      if (lower.includes("insert into invoices")) {
        const id = values[0] ? String(values[0]) : `inv_${Date.now()}`;
        const orderId = values[1] ? String(values[1]) : "";
        const orderNumber = values[2] ? String(values[2]) : "";
        const invoiceNumber = values[3] ? String(values[3]) : "";
        const invoiceDate = values[4] ? String(values[4]) : new Date().toISOString();
        const invoiceTitle = values[5] ? String(values[5]) : "TAX INVOICE";
        const sellerDetails = values[6] ?? {};
        const customerDetails = values[7] ?? {};
        const itemsSnapshot = values[8] ?? [];
        const totalsSnapshot = values[9] ?? {};
        const taxBreakup = values[10] ?? {};
        const currency = values[11] || "INR";
        const paymentMethod = values[12] || "COD";
        const paymentStatus = values[13] || "Paid";
        const placeOfSupply = values[14] || "";
        const stateCode = values[15] || "";

        const newInv = {
          id,
          order_id: orderId,
          order_number: orderNumber,
          invoice_number: invoiceNumber,
          invoice_date: invoiceDate,
          invoice_title: invoiceTitle,
          seller_details: sellerDetails,
          customer_details: customerDetails,
          items_snapshot: itemsSnapshot,
          totals_snapshot: totalsSnapshot,
          tax_breakup: taxBreakup,
          currency,
          payment_method: paymentMethod,
          payment_status: paymentStatus,
          place_of_supply: placeOfSupply,
          state_code: stateCode,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        const existingIdx = _mockInvoices.findIndex((inv) => inv.order_id === orderId);
        if (existingIdx !== -1) {
          _mockInvoices[existingIdx] = newInv;
        } else {
          _mockInvoices.push(newInv);
        }

        const o = _mockOrders.find((ord) => ord.id === orderId);
        if (o) {
          o.invoice_number = invoiceNumber;
          o.invoice_date = invoiceDate;
        }

        return [{ id }];
      }

      // SELECT from invoice_sequences
      if (lower.includes("from invoice_sequences")) {
        const yr = values[0] ? Number(values[0]) : new Date().getFullYear();
        const seq = _mockInvoiceSequences.get(yr) || 0;
        return [{ year: yr, last_seq: seq }];
      }

      // INSERT INTO invoice_sequences
      if (lower.includes("insert into invoice_sequences")) {
        const yr = values[0] ? Number(values[0]) : new Date().getFullYear();
        const current = (_mockInvoiceSequences.get(yr) || 0) + 1;
        _mockInvoiceSequences.set(yr, current);
        return [{ year: yr, last_seq: current }];
      }

      // INSERT INTO website_media
      if (lower.includes("insert into website_media")) {
        const id = values[0] ? String(values[0]) : `med_${Date.now()}`;
        const fileName = values[1] ? String(values[1]) : "media";
        const mimeType = values[2] ? String(values[2]) : "image/jpeg";
        const mediaType = values[3] ? String(values[3]) : "image";
        const sizeBytes = Number(values[4]) || 0;
        const dataBase64 = values[5] ? String(values[5]) : "";
        const createdAt = values[6] ? String(values[6]) : new Date().toISOString();
        const createdBy = values[7] ? String(values[7]) : "Admin";
        _mockWebsiteMedia.set(id, {
          id,
          file_name: fileName,
          mime_type: mimeType,
          media_type: mediaType,
          size_bytes: sizeBytes,
          data_base64: dataBase64,
          created_at: createdAt,
          created_by: createdBy,
        });
        return [{ id }];
      }

      // SELECT from website_media
      if (lower.includes("from website_media")) {
        if (lower.includes("where id =") || lower.includes("where id::text =")) {
          const idVal = values[0] ? String(values[0]) : "";
          if (idVal && _mockWebsiteMedia.has(idVal)) {
            return [_mockWebsiteMedia.get(idVal)];
          }
          return [];
        }
        return Array.from(_mockWebsiteMedia.values());
      }

      // UPDATE products
      if (lower.includes("update products")) {
        const targets: any[] = [];
        for (let i = values.length - 1; i >= 0; i--) {
          const v = values[i];
          if (Array.isArray(v)) {
            const idSet = new Set(v.map((x) => String(x || "").toLowerCase().trim()).filter(Boolean));
            for (const p of _mockProducts) {
              if (idSet.has(String(p.id).toLowerCase()) || idSet.has(String(p.slug).toLowerCase())) {
                if (!targets.some((t) => t.id === p.id)) {
                  targets.push(p);
                }
              }
            }
          } else {
            const val = String(v || "").toLowerCase().trim();
            if (!val) continue;
            const match = _mockProducts.find(
              (p) => String(p.id).toLowerCase() === val || String(p.slug).toLowerCase() === val,
            );
            if (match && !targets.some((t) => t.id === match.id)) {
              targets.push(match);
              break;
            }
          }
        }

        if (targets.length > 0) {
          const setStart = lower.indexOf(" set ");
          const whereIdx = lower.indexOf(" where ", Math.max(0, setStart));
          const retIdx = lower.indexOf(" returning ", Math.max(0, setStart));
          const endIdx =
            whereIdx >= 0 && retIdx >= 0
              ? Math.min(whereIdx, retIdx)
              : whereIdx >= 0
                ? whereIdx
                : retIdx >= 0
                  ? retIdx
                  : queryStr.length;
          const setSection = setStart >= 0 ? queryStr.slice(setStart + 5, endIdx) : queryStr;

          const assignmentRegex =
            /([a-zA-Z0-9_]+)\s*=\s*(?:COALESCE\(\s*)?(__VAL_(\d+)__|NULL|null|NOW\(\)|now\(\)|0|1|true|false)/g;
          const assignments: { field: string; token: string; valIdx?: number }[] = [];
          let match: RegExpExecArray | null;
          while ((match = assignmentRegex.exec(setSection)) !== null) {
            assignments.push({
              field: match[1].toLowerCase(),
              token: match[2],
              valIdx: match[3] !== undefined ? parseInt(match[3], 10) : undefined,
            });
          }

          for (const target of targets) {
            for (const { field, token, valIdx } of assignments) {
              const tokLow = token.toLowerCase();
              if (tokLow === "null") {
                target[field] = null;
              } else if (tokLow === "0") {
                target[field] = 0;
              } else if (tokLow === "1") {
                target[field] = 1;
              } else if (tokLow === "true") {
                target[field] = true;
              } else if (tokLow === "false") {
                target[field] = false;
              } else if (valIdx !== undefined) {
                let val = values[valIdx];
                if (typeof val === "string" && (val.startsWith("[") || val.startsWith("{"))) {
                  try {
                    val = JSON.parse(val);
                  } catch {
                    /* keep as string */
                  }
                }
                target[field] = val;
              }
            }
            target.updated_at = new Date().toISOString();
          }

          return targets;
        }
        return [];
      }

      // INSERT INTO products
      if (lower.includes("insert into products")) {
        const colMatch = queryStr.match(/insert\s+into\s+products\s*\(([^)]+)\)/i);
        let colNames: string[] = [];
        if (colMatch && colMatch[1]) {
          colNames = colMatch[1].split(",").map((c) => c.trim().toLowerCase());
        }

        const getVal = (colName: string, fallbackIdx?: number) => {
          if (colNames.length > 0) {
            const idx = colNames.indexOf(colName.toLowerCase());
            if (idx !== -1) {
              const valuesSection = queryStr.slice(queryStr.toLowerCase().indexOf("values"));
              const valTokensMatch = valuesSection.match(/\(([\s\S]*)\)/);
              if (valTokensMatch && valTokensMatch[1]) {
                const rawTokens = valTokensMatch[1].split(",").map((t) => t.trim());
                const tok = rawTokens[idx];
                if (tok) {
                  const valIdxMatch = tok.match(/__VAL_(\d+)__/);
                  if (valIdxMatch) {
                    return values[parseInt(valIdxMatch[1], 10)];
                  }
                  if (/^'(.*)'$/.test(tok)) return tok.slice(1, -1);
                  if (tok.toLowerCase() === "null") return null;
                  if (tok.toLowerCase() === "true") return true;
                  if (tok.toLowerCase() === "false") return false;
                  if (!isNaN(Number(tok))) return Number(tok);
                }
              }
            }
          }
          return fallbackIdx !== undefined ? values[fallbackIdx] : undefined;
        };

        const parseJsonVal = (raw: any, fallback: any) => {
          if (Array.isArray(raw)) return [...raw];
          if (typeof raw === "string") {
            try {
              return JSON.parse(raw);
            } catch {
              return fallback;
            }
          }
          return raw ?? fallback;
        };

        const id = getVal("id", 0) ? String(getVal("id", 0)) : `prod_${Date.now()}`;
        const name = getVal("name", 1) ? String(getVal("name", 1)) : "Product";
        const slug = getVal("slug", 2) ? String(getVal("slug", 2)) : id;

        let images = parseJsonVal(getVal("images"), null);
        if (!Array.isArray(images)) {
          images = [];
          for (const v of values) {
            if (
              Array.isArray(v) &&
              v.some(
                (item) =>
                  typeof item === "string" && (item.startsWith("/") || item.startsWith("http")),
              )
            ) {
              images = [...v];
              break;
            } else if (typeof v === "string" && v.startsWith("[")) {
              try {
                const p = JSON.parse(v);
                if (
                  Array.isArray(p) &&
                  p.some(
                    (item) =>
                      typeof item === "string" && (item.startsWith("/") || item.startsWith("http")),
                  )
                ) {
                  images = [...p];
                  break;
                }
              } catch {
                /* non-fatal */
              }
            }
          }
        }

        const rawCategory = getVal("category");
        const category = rawCategory != null ? String(rawCategory) : "Oversized Tees";
        const isDenim = category.toLowerCase() === "denim";
        const rawProdType = getVal("production_type");
        const prodType =
          rawProdType != null
            ? String(rawProdType).toLowerCase() === "embroidery"
              ? "embroidery"
              : "dtf"
            : values.some((v) => typeof v === "string" && v.toLowerCase() === "embroidery") ||
                lower.includes("'embroidery'")
              ? "embroidery"
              : "dtf";

        const rawPrice = getVal("price");
        const rawMrp = getVal("mrp");
        const rawCompare = getVal("compare_at_price");
        const rawStock = getVal("stock_quantity");
        const rawActive = getVal("is_active");
        const rawFeatured = getVal("is_featured");
        const rawBestSeller = getVal("is_best_seller");
        const rawLimitedEdition = getVal("is_limited_edition");

        const existingIdx = _mockProducts.findIndex((p) => String(p.id) === String(id));
        const newProd = {
          id,
          name,
          slug,
          sku: getVal("sku") ?? null,
          description: getVal("description") ?? "",
          details_html: getVal("details_html") ?? null,
          price: rawPrice !== undefined && rawPrice !== null ? Number(rawPrice) : 999,
          mrp: rawMrp !== undefined && rawMrp !== null ? Number(rawMrp) : null,
          compare_at_price: rawCompare !== undefined && rawCompare !== null ? Number(rawCompare) : null,
          is_tax_inclusive: getVal("is_tax_inclusive") !== false,
          currency: getVal("currency") ? String(getVal("currency")) : "INR",
          category,
          subcategory: getVal("subcategory") ?? null,
          collection: getVal("collection") ?? null,
          fit: getVal("fit") ?? null,
          department: getVal("department") ? String(getVal("department")) : "men",
          production_type: prodType,
          images: images.length ? images : ["/placeholder-tee.jpg"],
          sizes: parseJsonVal(getVal("sizes"), isDenim ? ["28", "30", "32", "34", "36"] : ["S", "M", "L", "XL", "XXL"]),
          colors: parseJsonVal(getVal("colors"), ["Black"]),
          color_variants: parseJsonVal(getVal("color_variants"), []),
          stock_quantity: rawStock !== undefined && rawStock !== null ? Number(rawStock) : 25,
          is_active: rawActive !== undefined ? (rawActive === false || rawActive === 0 ? 0 : 1) : 1,
          is_featured: rawFeatured ? 1 : 0,
          is_best_seller:
            rawBestSeller === 1 ||
            rawBestSeller === true ||
            rawBestSeller === "1" ||
            rawBestSeller === "true"
              ? 1
              : 0,
          is_limited_edition:
            rawLimitedEdition === 1 ||
            rawLimitedEdition === true ||
            rawLimitedEdition === "1" ||
            rawLimitedEdition === "true"
              ? 1
              : 0,
          tags: parseJsonVal(getVal("tags"), ["New"]),
          features: parseJsonVal(getVal("features"), []),
          care_instructions: parseJsonVal(getVal("care_instructions"), []),
          manufacturing_info: parseJsonVal(getVal("manufacturing_info"), {}),
          size_measurements: parseJsonVal(getVal("size_measurements"), []),
          front_showcase_image: getVal("front_showcase_image") ?? null,
          back_showcase_image: getVal("back_showcase_image") ?? null,
          front_showcase_title: getVal("front_showcase_title") ?? null,
          front_showcase_subtitle: getVal("front_showcase_subtitle") ?? null,
          back_showcase_title: getVal("back_showcase_title") ?? null,
          back_showcase_subtitle: getVal("back_showcase_subtitle") ?? null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        if (existingIdx >= 0) {
          _mockProducts[existingIdx] = { ..._mockProducts[existingIdx], ...newProd };
        } else {
          _mockProducts.push(newProd);
        }
        return [{ id }];
      }

      // SELECT / INSERT / UPDATE / DELETE from rate_limits
      if (lower.includes("rate_limits")) {
        if (lower.startsWith("select")) {
          const keyVal = values.find((v) => typeof v === "string");
          if (keyVal && _mockRateLimits.has(keyVal)) {
            return [{ ..._mockRateLimits.get(keyVal) }];
          }
          return [];
        }
        if (lower.startsWith("insert") || lower.startsWith("update")) {
          const keyVal = values[0] ? String(values[0]) : "";
          if (keyVal) {
            const attempts = typeof values[1] === "number" ? values[1] : 1;
            const firstAttempt = typeof values[2] === "number" ? values[2] : Date.now();
            const lastAttempt = typeof values[3] === "number" ? values[3] : Date.now();
            const blockedUntil = typeof values[4] === "number" ? values[4] : null;
            const expiresAt = typeof values[5] === "number" ? values[5] : Date.now() + 15 * 60 * 1000;
            _mockRateLimits.set(keyVal, {
              key: keyVal,
              attempts,
              first_attempt_at: firstAttempt,
              last_attempt_at: lastAttempt,
              blocked_until: blockedUntil,
              expires_at: expiresAt,
            });
          }
          return [];
        }
        if (lower.startsWith("delete")) {
          const keyVal = values.find((v) => typeof v === "string");
          if (keyVal) _mockRateLimits.delete(keyVal);
          return [];
        }
      }

      // SELECT / INSERT / UPDATE / DELETE from password_resets
      if (lower.includes("password_resets")) {
        if (lower.startsWith("select")) {
          const hashVal = values.find((v) => typeof v === "string" && v.length === 64);
          if (hashVal) {
            for (const r of _mockPasswordResets.values()) {
              if (r.token_hash === hashVal) return [{ ...r }];
            }
          }
          const emailVal = values.find((v) => typeof v === "string" && v.includes("@"));
          if (emailVal) {
            const matches: any[] = [];
            for (const r of _mockPasswordResets.values()) {
              if (r.email.toLowerCase() === emailVal.toLowerCase()) matches.push({ ...r });
            }
            return matches;
          }
          return Array.from(_mockPasswordResets.values());
        }
        if (lower.startsWith("insert")) {
          const id = String(values[0] || `pr_${Date.now()}`);
          const userId = values[1] ? String(values[1]) : null;
          const email = String(values[2] || "").toLowerCase();
          const tokenHash = String(values[3] || "");
          const expiresAt = String(values[4] || "");
          const usedAt = values[5] ? String(values[5]) : null;
          const ip = values[6] ? String(values[6]) : null;
          _mockPasswordResets.set(id, {
            id,
            user_id: userId,
            email,
            token_hash: tokenHash,
            expires_at: expiresAt,
            used_at: usedAt,
            ip_address: ip,
            created_at: new Date().toISOString(),
          });
          return [];
        }
        if (lower.startsWith("update")) {
          const emailVal = values.find((v) => typeof v === "string" && v.includes("@"));
          const idVal = values.find((v) => typeof v === "string" && v.startsWith("pr_"));
          for (const [id, r] of _mockPasswordResets.entries()) {
            if ((idVal && id === idVal) || (emailVal && r.email.toLowerCase() === emailVal.toLowerCase())) {
              r.used_at = new Date().toISOString();
            }
          }
          return [];
        }
        if (lower.startsWith("delete")) {
          const emailVal = values.find((v) => typeof v === "string" && v.includes("@"));
          if (emailVal) {
            for (const [id, r] of _mockPasswordResets.entries()) {
              if (r.email.toLowerCase() === emailVal.toLowerCase()) _mockPasswordResets.delete(id);
            }
          }
          return [];
        }
      }

      // SELECT / INSERT from email_logs
      if (lower.includes("email_logs")) {
        if (lower.startsWith("select")) {
          const orderIdVal = values.find((v) => typeof v === "string" && (v.startsWith("ord_") || v.startsWith("ORD")));
          const emailTypeVal = values.find((v) => typeof v === "string" && v.includes("_"));
          let matches = [..._mockEmailLogs];
          if (orderIdVal) {
            matches = matches.filter((l) => l.order_id === orderIdVal);
          }
          if (emailTypeVal) {
            matches = matches.filter((l) => l.email_type === emailTypeVal);
          }
          return matches.slice(0, 50);
        }
        if (lower.startsWith("insert")) {
          const parsedRow = parseMockInsertRow(queryStr, "email_logs", values);
          const newLog = parsedRow
            ? {
                id: parsedRow.id ? String(parsedRow.id) : `eml_${Date.now()}`,
                user_id: parsedRow.user_id ?? null,
                order_id: parsedRow.order_id ?? null,
                email_type: parsedRow.email_type ? String(parsedRow.email_type) : "UNKNOWN",
                recipient: parsedRow.recipient ? String(parsedRow.recipient) : "",
                sender: parsedRow.sender ? String(parsedRow.sender) : "order@riotous.store",
                status: parsedRow.status ? String(parsedRow.status) : "sent",
                provider: parsedRow.provider ? String(parsedRow.provider) : "brevo",
                provider_message_id: parsedRow.provider_message_id ?? null,
                error_message: parsedRow.error_message ?? null,
                created_at: parsedRow.created_at ? String(parsedRow.created_at) : new Date().toISOString(),
                sent_at: parsedRow.sent_at ?? null,
              }
            : {
                id: values[0] ? String(values[0]) : `eml_${Date.now()}`,
                user_id: values[1] ? String(values[1]) : null,
                order_id: values[2] ? String(values[2]) : null,
                email_type: values[3] ? String(values[3]) : "UNKNOWN",
                recipient: values[4] ? String(values[4]) : "",
                sender: values[5] ? String(values[5]) : "order@riotous.store",
                status: values[6] ? String(values[6]) : "sent",
                provider: values[7] ? String(values[7]) : "brevo",
                provider_message_id: values[8] ? String(values[8]) : null,
                error_message: values[9] ? String(values[9]) : null,
                created_at: values[10] ? String(values[10]) : new Date().toISOString(),
                sent_at: values[11] ? String(values[11]) : null,
              };
          _mockEmailLogs.unshift(newLog);
          return [newLog];
        }
      }

      // SELECT / UPDATE from featured_collections
      if (lower.includes("featured_collections")) {
        if (lower.startsWith("select")) {
          const idVal = values.find((v) => typeof v === "string" && (v.includes("best_sellers") || v.includes("latest_edition")));
          if (idVal) {
            return _mockFeaturedCollections.filter((c) => c.id === idVal);
          }
          return [..._mockFeaturedCollections];
        }
        if (lower.startsWith("update")) {
          const idVal = values.find((v) => typeof v === "string" && (v.includes("best_sellers") || v.includes("latest_edition")));
          if (idVal) {
            const col = _mockFeaturedCollections.find((c) => c.id === idVal);
            if (col) {
              const enabledVal = values.find((v) => typeof v === "boolean" || v === 1 || v === 0);
              if (enabledVal !== undefined) col.is_enabled = Number(enabledVal);
              col.updated_at = new Date().toISOString();
            }
          }
          return [];
        }
      }

      // SELECT / INSERT / DELETE from featured_collection_items
      if (lower.includes("featured_collection_items")) {
        if (lower.startsWith("select")) {
          let colIdVal = values.find(
            (v) =>
              typeof v === "string" &&
              (v.includes("best_sellers") || v.includes("latest_edition")),
          );
          if (!colIdVal) {
            const m = queryStr.match(/collection_id\s*=\s*['"]?([a-zA-Z0-9_-]+)['"]?/i);
            if (m) colIdVal = m[1];
          }
          let items = [..._mockFeaturedCollectionItems];
          if (colIdVal) {
            items = items.filter((it) => it.collection_id === colIdVal);
          }
          items.sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
          if (lower.includes("join products")) {
            return items.map((it) => {
              const prod = _mockProducts.find((p) => String(p.id) === String(it.product_id));
              return {
                ...it,
                id: prod?.id || it.product_id,
                name: prod?.name || "Streetwear Product",
                slug: prod?.slug || "streetwear-product",
                description: prod?.description || "Heavyweight cotton streetwear tee.",
                price: prod?.price || 599,
                mrp: prod?.mrp || 899,
                compare_at_price: prod?.compare_at_price || 899,
                department: prod?.department || "men",
                category: prod?.category || "Tees",
                images: prod?.images || ["/placeholder-tee.jpg"],
                sizes: prod?.sizes || ["S", "M", "L", "XL", "XXL"],
                colors: prod?.colors || ["Black"],
                color_variants: prod?.color_variants || [],
                tags: prod?.tags || ["Trending"],
                stock_quantity: prod?.stock_quantity ?? 25,
                is_active: prod?.is_active ?? 1,
                is_featured: prod?.is_featured ?? 0,
              };
            });
          }
          return items;
        }
        if (lower.startsWith("insert")) {
          const colIdMatch = queryStr.match(/['"](men_best_sellers|men_latest_edition|women_best_sellers|women_latest_edition)['"]/i);
          const colId = values.find((v) => typeof v === "string" && (v.includes("best_sellers") || v.includes("latest_edition"))) || (colIdMatch ? colIdMatch[1] : values[1]);
          const prodId = values.find((v) => typeof v === "string" && (v.startsWith("prod") || (v !== colId && !v.startsWith("fci_")))) || values[2];
          const orderVal = values.find((v) => typeof v === "number");
          const id = values.find((v) => typeof v === "string" && v.startsWith("fci_")) || `fci_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const newItem = {
            id,
            collection_id: colId,
            product_id: prodId,
            display_order: Number(orderVal ?? 0),
            created_at: new Date().toISOString(),
          };
          _mockFeaturedCollectionItems.push(newItem);
          return [newItem];
        }
        if (lower.startsWith("delete")) {
          let colIdVal = values.find(
            (v) =>
              typeof v === "string" &&
              (v.includes("best_sellers") || v.includes("latest_edition")),
          );
          if (!colIdVal) {
            const m = queryStr.match(/collection_id\s*=\s*['"]?([a-zA-Z0-9_-]+)['"]?/i);
            if (m) colIdVal = m[1];
          }
          if (colIdVal) {
            _mockFeaturedCollectionItems = _mockFeaturedCollectionItems.filter(
              (it) => it.collection_id !== colIdVal,
            );
          }
          return [];
        }
      }

      // SELECT / INSERT / UPDATE / DELETE from product_bundles
      if (lower.includes("product_bundles")) {
        if (lower.startsWith("select")) {
          const whereIdMatch = /where\s+id\s*=\s*__VAL_(\d+)__/i.exec(queryStr);
          const idMatch = whereIdMatch
            ? values[parseInt(whereIdMatch[1], 10)]
            : values.find((v) => typeof v === "string" && v.startsWith("bnd_"));
          let rows = [..._mockProductBundles];
          if (idMatch) {
            rows = rows.filter((b) => String(b.id) === String(idMatch));
          }
          if (lower.includes("is_active = 1") || lower.includes("is_active = true")) {
            rows = rows.filter((b) => b.is_active === 1 || b.is_active === true);
          }
          if (lower.includes("featured_on_home = 1") || lower.includes("featured_on_home = true")) {
            rows = rows.filter((b) => b.featured_on_home === 1 || b.featured_on_home === true);
          }
          rows.sort((a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0));
          return rows;
        }
        if (lower.startsWith("insert")) {
          const insertMatch = /insert\s+into\s+product_bundles\s*\(([^)]+)\)\s*values\s*\(([^)]+)\)/i.exec(
            queryStr.replace(/\n/g, " "),
          );
          const colMap: Record<string, any> = {};
          if (insertMatch) {
            const cols = insertMatch[1].split(",").map((c) => c.trim().toLowerCase());
            const valsRaw = insertMatch[2].split(",").map((v) => v.trim());
            cols.forEach((col, i) => {
              const token = valsRaw[i] ?? "";
              const valMatch = /^__VAL_(\d+)__$/.exec(token);
              if (valMatch) {
                colMap[col] = values[parseInt(valMatch[1], 10)];
              } else if (token.startsWith("'") && token.endsWith("'")) {
                colMap[col] = token.slice(1, -1);
              } else if (token.toLowerCase() === "true") {
                colMap[col] = 1;
              } else if (token.toLowerCase() === "false") {
                colMap[col] = 0;
              } else if (token.toLowerCase() === "null") {
                colMap[col] = null;
              } else if (!Number.isNaN(Number(token)) && token !== "") {
                colMap[col] = Number(token);
              } else {
                colMap[col] = token;
              }
            });
          }
          const id = colMap.id ? String(colMap.id) : values[0] ? String(values[0]) : `bnd_${Date.now()}`;
          const newBundle = {
            id,
            title: String(colMap.title ?? (insertMatch ? "Bundle" : values[1] ?? "Bundle")),
            top_product_id: String(
              colMap.top_product_id ?? (insertMatch ? "" : values[2] ?? ""),
            ),
            bottom_product_id: String(
              colMap.bottom_product_id ?? (insertMatch ? "" : values[3] ?? ""),
            ),
            discount_type: String(
              colMap.discount_type ?? (insertMatch ? "percentage" : values[4] ?? "percentage"),
            ),
            discount_value: Number(
              colMap.discount_value ?? (insertMatch ? 15 : values[5] ?? 15),
            ),
            cover_image_url: insertMatch
              ? colMap.cover_image_url
                ? String(colMap.cover_image_url)
                : null
              : values[6]
                ? String(values[6])
                : null,
            is_active:
              (insertMatch ? colMap.is_active : values[7]) === 0 ||
              (insertMatch ? colMap.is_active : values[7]) === false
                ? 0
                : 1,
            featured_on_home:
              (insertMatch ? colMap.featured_on_home : values[8]) === 0 ||
              (insertMatch ? colMap.featured_on_home : values[8]) === false
                ? 0
                : 1,
            display_order: Number(
              colMap.display_order ?? (insertMatch ? 0 : values[9] ?? 0),
            ),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          const idx = _mockProductBundles.findIndex((b) => b.id === id);
          if (idx >= 0) {
            _mockProductBundles[idx] = { ..._mockProductBundles[idx], ...newBundle };
          } else {
            _mockProductBundles.push(newBundle);
          }
          return [newBundle];
        }
        if (lower.startsWith("update")) {
          const targetId = values[values.length - 1] ? String(values[values.length - 1]) : "";
          const target = _mockProductBundles.find((b) => b.id === targetId);
          if (target) {
            const assignmentRegex = /([a-zA-Z0-9_]+)\s*=\s*(__VAL_(\d+)__|NULL|null|NOW\(\)|now\(\))/g;
            let m: RegExpExecArray | null;
            while ((m = assignmentRegex.exec(queryStr)) !== null) {
              const field = m[1].toLowerCase();
              const tok = m[2];
              const idx = m[3] !== undefined ? parseInt(m[3], 10) : undefined;
              if (tok.toLowerCase() === "null") {
                target[field] = null;
              } else if (idx !== undefined) {
                target[field] = values[idx];
              }
            }
            target.updated_at = new Date().toISOString();
            return [target];
          }
          return [];
        }
        if (lower.startsWith("delete")) {
          const targetId = values[0] ? String(values[0]) : "";
          if (targetId) {
            _mockProductBundles = _mockProductBundles.filter((b) => b.id !== targetId);
          }
          return [];
        }
      }

      return [];
    };

    (mockSql as any).query = async (str: string) => mockSql([str] as any);
    return mockSql as any;
  }
}

/**
 * Initializes or verifies database schema and initial catalog.
 * Highly optimized with single check.
 */
let _storeSettingsSchemaEnsured = false;

/**
 * Ensures the `store_settings` table, all Tax/Invoice/System columns, and the 'default' seed row exist.
 * Idempotent and compatible with Cloudflare D1 (SQLite), Neon PostgreSQL, and the local mock engine.
 */
export async function ensureStoreSettingsSchema(sqlInstance?: any): Promise<void> {
  if (_storeSettingsSchemaEnsured) return;
  const sql = sqlInstance || getSql();
  try {
    if (isD1Active() || Boolean(getLocalD1Token())) {
      const checkCol = await sql`
        SELECT name FROM pragma_table_info('store_settings') WHERE name = 'deleted_product_ids' LIMIT 1
      `.catch(() => []);
      if (checkCol && checkCol.length > 0) {
        const seedCheck = await sql`
          SELECT 1 FROM store_settings WHERE id = 'default' LIMIT 1
        `.catch(() => []);
        if (seedCheck && seedCheck.length > 0) {
          _storeSettingsSchemaEnsured = true;
          return;
        }
      }
    }

    await sql`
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
        legal_business_name TEXT DEFAULT 'RIOTOUS Brandworks',
        seller_pan TEXT DEFAULT '',
        seller_state TEXT DEFAULT 'Gujarat',
        seller_state_code TEXT DEFAULT '24',
        seller_pincode TEXT DEFAULT '395006',
        is_gst_registered INTEGER NOT NULL DEFAULT 0,
        default_hsn_code TEXT DEFAULT '6109',
        default_gst_rate REAL NOT NULL DEFAULT 5,
        authorized_signatory_name TEXT DEFAULT 'Authorized Signatory',
        invoice_prefix TEXT DEFAULT 'RIO',
        invoice_notes TEXT DEFAULT '1. Goods once sold are eligible for return/exchange within 7 days as per RIOTOUS policy.
2. Subject to Surat jurisdiction.',
        deleted_product_ids TEXT DEFAULT '[]',
        initial_catalog_seeded INTEGER DEFAULT 0,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_by TEXT DEFAULT 'Admin'
      )
    `;

    const alterCols = [
      `ALTER TABLE store_settings ADD COLUMN legal_business_name TEXT DEFAULT 'RIOTOUS Brandworks'`,
      `ALTER TABLE store_settings ADD COLUMN seller_pan TEXT DEFAULT ''`,
      `ALTER TABLE store_settings ADD COLUMN seller_state TEXT DEFAULT 'Gujarat'`,
      `ALTER TABLE store_settings ADD COLUMN seller_state_code TEXT DEFAULT '24'`,
      `ALTER TABLE store_settings ADD COLUMN seller_pincode TEXT DEFAULT '395006'`,
      `ALTER TABLE store_settings ADD COLUMN is_gst_registered INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE store_settings ADD COLUMN default_hsn_code TEXT DEFAULT '6109'`,
      `ALTER TABLE store_settings ADD COLUMN default_gst_rate REAL NOT NULL DEFAULT 5`,
      `ALTER TABLE store_settings ADD COLUMN authorized_signatory_name TEXT DEFAULT 'Authorized Signatory'`,
      `ALTER TABLE store_settings ADD COLUMN invoice_prefix TEXT DEFAULT 'RIO'`,
      `ALTER TABLE store_settings ADD COLUMN invoice_notes TEXT DEFAULT ''`,
      `ALTER TABLE store_settings ADD COLUMN deleted_product_ids TEXT DEFAULT '[]'`,
    ];

    for (const stmt of alterCols) {
      try {
        await (sql as any).query(stmt);
      } catch {
        /* column already exists */
      }
    }

    try {
      await sql`
        INSERT INTO store_settings (id, store_name, currency_symbol, currency_code)
        VALUES ('default', 'RIOTOUS', '₹', 'INR')
        ON CONFLICT (id) DO NOTHING
      `;
    } catch {
      /* seed row already exists */
    }

    _storeSettingsSchemaEnsured = true;
  } catch (err) {
    console.warn("[DB] ensureStoreSettingsSchema notice:", err);
  }
}

export async function ensureDbSchema() {
  if (_schemaInitialized) return;

  // Never store a shared Promise doing D1/network I/O at module scope:
  // with Cloudflare Workers handle_cross_request_promise_resolution, each request
  // must await only promises created within its own active request context.
  const sql = getSql();
  await ensureStoreSettingsSchema(sql);

  const isD1Runtime = isD1Active() || Boolean(getLocalD1Token());
  if (!isD1Runtime && !getDatabaseUrl()) {
    // In-memory local fallback already holds all tables and seed rows synchronously
    _schemaInitialized = true;
    return;
  }

  if (isD1Runtime) {
    try {
      const expectedTables = [
        "products",
        "orders",
        "order_items",
        "invoices",
        "invoice_sequences",
        "rate_limits",
        "password_resets",
        "email_logs",
        "email_otps",
        "amazon_export_templates",
        "product_bundles",
        "featured_collections",
        "featured_collection_items",
        "coupons",
        "coupon_usage",
        "coupon_tier_campaigns",
        "coupon_popup_settings",
        "coupon_popup_events",
        "bag_recommendation_settings",
        "bag_category_rules",
        "recommendation_events",
      ];

      const [
        existingTables,
        orderCols,
        productCols,
        couponCols,
        popupCols,
        orderItemCols,
      ] =
        typeof (sql as any).batch === "function"
          ? await (sql as any).batch([
              {
                strings: `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${expectedTables.map((t) => `'${t}'`).join(",")})`,
              },
              {
                strings:
                  "SELECT name FROM pragma_table_info('orders') WHERE name IN ('deleted_at','invoice_number','coupon_id')",
              },
              {
                strings:
                  "SELECT name FROM pragma_table_info('products') WHERE name IN ('is_limited_edition','is_best_seller','fit','production_type','front_showcase_image')",
              },
              {
                strings:
                  "SELECT name FROM pragma_table_info('coupons') WHERE name IN ('client_request_id','first_order_only')",
              },
              {
                strings:
                  "SELECT name FROM pragma_table_info('coupon_popup_settings') WHERE name IN ('show_on_desktop')",
              },
              {
                strings:
                  "SELECT name FROM pragma_table_info('order_items') WHERE name IN ('recommended_source')",
              },
            ])
          : await Promise.all([
              sql.query(
                `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${expectedTables.map((t) => `'${t}'`).join(",")})`,
              ),
              sql`SELECT name FROM pragma_table_info('orders') WHERE name IN ('deleted_at','invoice_number','coupon_id')`,
              sql`SELECT name FROM pragma_table_info('products') WHERE name IN ('is_limited_edition','is_best_seller','fit','production_type','front_showcase_image')`,
              sql`SELECT name FROM pragma_table_info('coupons') WHERE name IN ('client_request_id','first_order_only')`,
              sql`SELECT name FROM pragma_table_info('coupon_popup_settings') WHERE name IN ('show_on_desktop')`,
              sql`SELECT name FROM pragma_table_info('order_items') WHERE name IN ('recommended_source')`,
            ]);

      const tableSet = new Set((existingTables || []).map((r: any) => String(r.name)));
      const hasAllTables = expectedTables.every((t) => tableSet.has(t));
      const hasOrderCols = (orderCols || []).length >= 3;
      const hasProductCols = (productCols || []).length >= 5;
      const hasCouponCols = (couponCols || []).length >= 2;
      const hasPopupCols = (popupCols || []).length >= 1;
      const hasOrderItemCols = (orderItemCols || []).length >= 1;

      if (
        hasAllTables &&
        hasOrderCols &&
        hasProductCols &&
        hasCouponCols &&
        hasPopupCols &&
        hasOrderItemCols
      ) {
        _schemaInitialized = true;
        return;
      }
    } catch (probeErr) {
      console.warn("[DB] Fast schema probe notice, running idempotent check:", probeErr);
    }
  }

  try {
    try {
      await sql`
        CREATE TABLE IF NOT EXISTS amazon_export_templates (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          purpose TEXT NOT NULL DEFAULT 'General',
          file_name TEXT NOT NULL,
          file_format TEXT NOT NULL,
          headers TEXT NOT NULL DEFAULT '[]',
          mapping TEXT NOT NULL DEFAULT '{}',
          is_active INTEGER NOT NULL DEFAULT 1,
          created_by TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `;
    } catch {
      /* amazon_export_templates already exists */
    }

    // Ensure invoices and invoice_sequences tables exist
    try {
      await sql`
        CREATE TABLE IF NOT EXISTS invoices (
          id TEXT PRIMARY KEY,
          order_id TEXT UNIQUE NOT NULL,
          order_number TEXT NOT NULL,
          invoice_number TEXT UNIQUE NOT NULL,
          invoice_date TEXT NOT NULL,
          invoice_title TEXT NOT NULL DEFAULT 'TAX INVOICE',
          seller_details TEXT NOT NULL DEFAULT '{}',
          customer_details TEXT NOT NULL DEFAULT '{}',
          items_snapshot TEXT NOT NULL DEFAULT '[]',
          totals_snapshot TEXT NOT NULL DEFAULT '{}',
          tax_breakup TEXT NOT NULL DEFAULT '{}',
          currency TEXT NOT NULL DEFAULT 'INR',
          payment_method TEXT NOT NULL DEFAULT 'COD',
          payment_status TEXT NOT NULL DEFAULT 'Pending',
          place_of_supply TEXT,
          state_code TEXT,
          pdf_storage_key TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS invoice_sequences (
          year INTEGER PRIMARY KEY,
          last_seq INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `;

      // Ensure rate_limits and password_resets tables exist for authentication security
      await sql`
        CREATE TABLE IF NOT EXISTS rate_limits (
          key TEXT PRIMARY KEY,
          attempts INTEGER NOT NULL DEFAULT 1,
          first_attempt_at INTEGER NOT NULL,
          last_attempt_at INTEGER NOT NULL,
          blocked_until INTEGER DEFAULT NULL,
          expires_at INTEGER NOT NULL
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS idx_rate_limits_expires ON rate_limits (expires_at)`;

      await sql`
        CREATE TABLE IF NOT EXISTS password_resets (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          email TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL,
          used_at TEXT DEFAULT NULL,
          ip_address TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS idx_password_resets_token_hash ON password_resets (token_hash)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_password_resets_email ON password_resets (email, expires_at)`;

      // Ensure email_logs and email_otps exist for Brevo integration
      await sql`
        CREATE TABLE IF NOT EXISTS email_logs (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          order_id TEXT,
          email_type TEXT NOT NULL,
          recipient TEXT NOT NULL,
          sender TEXT NOT NULL,
          status TEXT NOT NULL,
          provider TEXT NOT NULL DEFAULT 'brevo',
          provider_message_id TEXT,
          error_message TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          sent_at TEXT
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS idx_email_logs_created ON email_logs (created_at DESC)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_email_logs_type ON email_logs (email_type)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_email_logs_order ON email_logs (order_id)`;

      await sql`
        CREATE TABLE IF NOT EXISTS email_otps (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL,
          otp TEXT NOT NULL,
          purpose TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS idx_email_otps_lookup ON email_otps (email, purpose, expires_at)`;

      // Ensure orders table has invoice and soft-delete fields
      for (const stmt of [
        `ALTER TABLE orders ADD COLUMN invoice_number TEXT`,
        `ALTER TABLE orders ADD COLUMN invoice_date TEXT`,
        `ALTER TABLE orders ADD COLUMN deleted_at TEXT`,
        `ALTER TABLE orders ADD COLUMN deleted_by TEXT`,
        `ALTER TABLE orders ADD COLUMN deleted_reason TEXT`,
      ]) {
        try {
          await (sql as any).query(stmt);
        } catch {
          /* column may already exist */
        }
      }
      try {
        await sql`CREATE INDEX IF NOT EXISTS idx_orders_invoice_number ON orders (invoice_number)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_orders_deleted_at ON orders (deleted_at, created_at DESC)`;
      } catch {
        /* index may already exist */
      }

      // Ensure products table fields exist
      for (const stmt of [
        `ALTER TABLE products ADD COLUMN sku TEXT`,
        `ALTER TABLE products ADD COLUMN seo_title TEXT`,
        `ALTER TABLE products ADD COLUMN seo_description TEXT`,
        `ALTER TABLE products ADD COLUMN front_showcase_image TEXT`,
        `ALTER TABLE products ADD COLUMN back_showcase_image TEXT`,
        `ALTER TABLE products ADD COLUMN front_showcase_title TEXT`,
        `ALTER TABLE products ADD COLUMN front_showcase_subtitle TEXT`,
        `ALTER TABLE products ADD COLUMN back_showcase_title TEXT`,
        `ALTER TABLE products ADD COLUMN back_showcase_subtitle TEXT`,
        `ALTER TABLE products ADD COLUMN production_type TEXT DEFAULT 'dtf'`,
        `ALTER TABLE products ADD COLUMN fit TEXT`,
        `ALTER TABLE products ADD COLUMN is_best_seller INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE products ADD COLUMN is_limited_edition INTEGER NOT NULL DEFAULT 0`,
      ]) {
        try {
          await (sql as any).query(stmt);
        } catch {
          /* column may already exist */
        }
      }
      try {
        await sql`CREATE INDEX IF NOT EXISTS idx_products_prod_type ON products (production_type)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_products_category_fit ON products (category, fit)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_products_best_seller ON products (category, department, is_best_seller, is_active)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_products_limited_edition ON products (is_limited_edition, is_active, department)`;
      } catch {
        /* index setup handled */
      }

      // Product Bundles / Pairs ("PAIR AND SAVE") table
      try {
        await sql`
          CREATE TABLE IF NOT EXISTS product_bundles (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            top_product_id TEXT NOT NULL,
            bottom_product_id TEXT NOT NULL,
            discount_type TEXT NOT NULL DEFAULT 'percentage',
            discount_value NUMERIC NOT NULL DEFAULT 15,
            cover_image_url TEXT,
            is_active INTEGER NOT NULL DEFAULT 1,
            featured_on_home INTEGER NOT NULL DEFAULT 1,
            display_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
          )
        `;
        await sql`CREATE INDEX IF NOT EXISTS idx_product_bundles_active ON product_bundles (is_active, featured_on_home, display_order ASC)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_product_bundles_top ON product_bundles (top_product_id)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_product_bundles_bottom ON product_bundles (bottom_product_id)`;
      } catch {
        /* product_bundles setup handled */
      }

      // High-Performance Query Indexes
      try {
        await sql`CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON order_items (product_id)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_orders_status_created ON orders (status, created_at DESC)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_products_dept_status_feat ON products (department, is_active, is_featured DESC, created_at DESC)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_products_updated_at ON products (updated_at DESC)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_product_variants_prod_stock ON product_variants (product_id, stock_quantity)`;
      } catch {
        /* indexes setup handled */
      }

      // Featured Collections Tables & Seed
      try {
        await sql`
          CREATE TABLE IF NOT EXISTS featured_collections (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            slug TEXT UNIQUE NOT NULL,
            department TEXT NOT NULL,
            collection_type TEXT NOT NULL,
            description TEXT,
            banner_url TEXT,
            is_enabled INTEGER NOT NULL DEFAULT 1,
            display_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
          )
        `;
        await sql`CREATE INDEX IF NOT EXISTS idx_featured_collections_dept ON featured_collections (department, collection_type, is_enabled)`;
        await sql`
          CREATE TABLE IF NOT EXISTS featured_collection_items (
            id TEXT PRIMARY KEY,
            collection_id TEXT NOT NULL REFERENCES featured_collections(id) ON DELETE CASCADE,
            product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
            display_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(collection_id, product_id)
          )
        `;
        await sql`CREATE INDEX IF NOT EXISTS idx_fci_collection_order ON featured_collection_items (collection_id, display_order ASC)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_fci_product_id ON featured_collection_items (product_id)`;

        await sql`
          INSERT INTO featured_collections (id, title, slug, department, collection_type, description, is_enabled, display_order)
          VALUES 
            ('men_best_sellers', 'Men''s Best Sellers', 'men/best-sellers', 'men', 'best_sellers', 'Verified customer favorites and top-selling heavyweight streetwear for men.', 1, 1),
            ('men_latest_edition', 'Men''s Latest Edition', 'men/latest-edition', 'men', 'latest_edition', 'Fresh seasonal drops, limited releases, and oversized DTF graphic tees for men.', 1, 2),
            ('women_best_sellers', 'Women''s Best Sellers', 'women/best-sellers', 'women', 'best_sellers', 'Curated best-selling streetwear, relaxed silhouettes, and everyday statement tees for women.', 1, 3),
            ('women_latest_edition', 'Women''s Latest Edition', 'women/latest-edition', 'women', 'latest_edition', 'New seasonal arrivals, cropped fits, baby tees, and oversized streetwear for women.', 1, 4)
          ON CONFLICT (id) DO NOTHING
        `;
      } catch {
        /* featured collections setup handled */
      }

      // Coupons & Tier Campaign columns & tables
      const couponAlterStatements = [
        `ALTER TABLE coupons ADD COLUMN first_order_only INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE coupons ADD COLUMN show_to_shoppers INTEGER NOT NULL DEFAULT 1`,
        `ALTER TABLE coupons ADD COLUMN show_on_product_page INTEGER NOT NULL DEFAULT 1`,
        `ALTER TABLE coupons ADD COLUMN show_at_checkout INTEGER NOT NULL DEFAULT 1`,
        `ALTER TABLE coupons ADD COLUMN show_in_cart INTEGER NOT NULL DEFAULT 1`,
        `ALTER TABLE coupons ADD COLUMN highlight_best_offer INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE coupons ADD COLUMN display_priority INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE coupons ADD COLUMN department_scope TEXT NOT NULL DEFAULT 'both'`,
        `ALTER TABLE coupons ADD COLUMN minimum_quantity INTEGER NOT NULL DEFAULT 1`,
        `ALTER TABLE coupons ADD COLUMN allow_stacking INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE coupons ADD COLUMN terms_and_conditions TEXT`,
        `ALTER TABLE coupons ADD COLUMN ui_bg_color TEXT DEFAULT '#F0FDF4'`,
        `ALTER TABLE coupons ADD COLUMN ui_border_color TEXT DEFAULT '#16A34A'`,
        `ALTER TABLE coupons ADD COLUMN ui_text_color TEXT DEFAULT '#14532D'`,
        `ALTER TABLE coupons ADD COLUMN ui_highlight_label TEXT DEFAULT 'BEST PRICE FOR YOU'`,
        `ALTER TABLE coupons ADD COLUMN ui_shine_enabled INTEGER NOT NULL DEFAULT 1`,
        `ALTER TABLE coupons ADD COLUMN client_request_id TEXT`,
      ];
      for (const stmt of couponAlterStatements) {
        try {
          await (sql as any).query(stmt);
        } catch {
          /* column already exists */
        }
      }
      try {
        await sql`CREATE INDEX IF NOT EXISTS idx_coupons_public_active ON coupons (is_active, show_to_shoppers, deleted_at)`;
        await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_coupons_client_request_id ON coupons (client_request_id)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_coupons_code_normalized ON coupons (UPPER(TRIM(code)))`;
      } catch {
        /* index handled */
      }
      try {
        await sql`
          CREATE TABLE IF NOT EXISTS coupon_tier_campaigns (
            id TEXT PRIMARY KEY DEFAULT 'default',
            is_enabled INTEGER NOT NULL DEFAULT 0,
            heading TEXT NOT NULL DEFAULT 'UNLOCK UP TO 20% OFF',
            auto_apply INTEGER NOT NULL DEFAULT 1,
            show_progress_bar INTEGER NOT NULL DEFAULT 1,
            allow_stacking INTEGER NOT NULL DEFAULT 0,
            eligible_categories TEXT NOT NULL DEFAULT '[]',
            excluded_product_ids TEXT NOT NULL DEFAULT '[]',
            tiers_json TEXT NOT NULL DEFAULT '[]',
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_by TEXT DEFAULT 'System'
          )
        `;
        await sql`
          INSERT INTO coupon_tier_campaigns (
            id, is_enabled, heading, auto_apply, show_progress_bar, allow_stacking,
            eligible_categories, excluded_product_ids, tiers_json, updated_by
          )
          VALUES ('default', 0, 'UNLOCK UP TO 20% OFF', 1, 1, 0, '[]', '[]', '[]', 'System')
          ON CONFLICT (id) DO NOTHING
        `;
      } catch {
        /* coupon_tier_campaigns setup handled */
      }
      try {
        await sql`
          CREATE TABLE IF NOT EXISTS coupon_popup_settings (
            id TEXT PRIMARY KEY DEFAULT 'default',
            is_enabled INTEGER NOT NULL DEFAULT 0,
            coupon_id TEXT,
            heading TEXT NOT NULL DEFAULT 'UNLOCK EXTRA SAVINGS',
            description TEXT NOT NULL DEFAULT 'Copy this exclusive drop code and apply it at checkout.',
            display_duration_seconds INTEGER NOT NULL DEFAULT 5,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_by TEXT DEFAULT 'System'
          )
        `;
        const popupAlterStatements = [
          `ALTER TABLE coupon_popup_settings ADD COLUMN subheading TEXT NOT NULL DEFAULT 'LIMITED TIME DROP'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN discount_display_text TEXT`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN copy_button_text TEXT NOT NULL DEFAULT 'Copy Code'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN success_notification_text TEXT NOT NULL DEFAULT 'Coupon code copied!'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN image_url TEXT`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN bg_color TEXT NOT NULL DEFAULT '#FFFFFF'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN heading_color TEXT NOT NULL DEFAULT '#09090B'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN description_color TEXT NOT NULL DEFAULT '#52525B'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN button_color TEXT NOT NULL DEFAULT '#09090B'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN button_text_color TEXT NOT NULL DEFAULT '#FFFFFF'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN coupon_box_color TEXT NOT NULL DEFAULT '#F4F4F5'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN popup_position TEXT NOT NULL DEFAULT 'bottom-right'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN show_progress_bar INTEGER NOT NULL DEFAULT 1`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN delay_seconds INTEGER NOT NULL DEFAULT 1`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN frequency TEXT NOT NULL DEFAULT 'once_per_session'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN starts_at TEXT`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN expires_at TEXT`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN page_visibility_mode TEXT NOT NULL DEFAULT 'all_public'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN allowed_pages TEXT NOT NULL DEFAULT '[]'`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN show_on_mobile INTEGER NOT NULL DEFAULT 1`,
          `ALTER TABLE coupon_popup_settings ADD COLUMN show_on_desktop INTEGER NOT NULL DEFAULT 1`,
        ];
        for (const stmt of popupAlterStatements) {
          try {
            await (sql as any).query(stmt);
          } catch {
            /* column already exists */
          }
        }
        await sql`
          INSERT INTO coupon_popup_settings (
            id, is_enabled, coupon_id, heading, description, display_duration_seconds, updated_by
          )
          VALUES (
            'default', 0, NULL, 'UNLOCK EXTRA SAVINGS',
            'Copy this exclusive drop code and apply it at checkout.',
            5, 'System'
          )
          ON CONFLICT (id) DO NOTHING
        `;
        await sql`
          CREATE TABLE IF NOT EXISTS coupon_popup_events (
            id TEXT PRIMARY KEY,
            coupon_id TEXT,
            coupon_code TEXT,
            event_type TEXT NOT NULL,
            session_id TEXT,
            page_path TEXT,
            device_type TEXT DEFAULT 'desktop',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
          )
        `;
        await sql`
          CREATE TABLE IF NOT EXISTS bag_recommendation_settings (
            id TEXT PRIMARY KEY DEFAULT 'default',
            enable_empty_bag_recommendations INTEGER NOT NULL DEFAULT 1,
            enable_cross_selling INTEGER NOT NULL DEFAULT 1,
            empty_bag_heading TEXT NOT NULL DEFAULT 'You Might Like',
            empty_bag_subheading TEXT NOT NULL DEFAULT 'Find your next favourite fit.',
            empty_bag_mode TEXT NOT NULL DEFAULT 'auto',
            empty_bag_priority TEXT NOT NULL DEFAULT 'balanced',
            manual_empty_product_ids TEXT NOT NULL DEFAULT '[]',
            max_products INTEGER NOT NULL DEFAULT 8,
            enable_quick_add INTEGER NOT NULL DEFAULT 1,
            cross_sell_tee_heading TEXT NOT NULL DEFAULT 'Complete Your Look',
            cross_sell_tee_subheading TEXT NOT NULL DEFAULT 'Pair your tee with the perfect denim.',
            cross_sell_denim_heading TEXT NOT NULL DEFAULT 'Style It With',
            cross_sell_denim_subheading TEXT NOT NULL DEFAULT 'Find the perfect tee to match your denim.',
            cross_sell_both_heading TEXT NOT NULL DEFAULT 'More Essentials For You',
            cross_sell_both_subheading TEXT NOT NULL DEFAULT 'Complete your rotation with picks not yet in your bag.',
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_by TEXT DEFAULT 'System'
          )
        `;
        await sql`
          INSERT INTO bag_recommendation_settings (id) VALUES ('default')
          ON CONFLICT (id) DO NOTHING
        `;
        await sql`
          CREATE TABLE IF NOT EXISTS bag_category_rules (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            trigger_category_slugs TEXT NOT NULL DEFAULT '[]',
            trigger_keywords TEXT NOT NULL DEFAULT '[]',
            target_category_slugs TEXT NOT NULL DEFAULT '[]',
            target_keywords TEXT NOT NULL DEFAULT '[]',
            heading TEXT NOT NULL,
            subheading TEXT NOT NULL DEFAULT '',
            priority INTEGER NOT NULL DEFAULT 10,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_by TEXT DEFAULT 'System'
          )
        `;
        await sql`
          INSERT INTO bag_category_rules (
            id, name, trigger_category_slugs, trigger_keywords, target_category_slugs, target_keywords,
            heading, subheading, priority, is_active, updated_by
          )
          VALUES
          (
            'rule_tees_to_denim',
            'T-Shirts -> Denim',
            '["classic-tees","essential-tees","heavyweight-tees","oversized-tees","printed-tees","embroidered-tees","t-shirts","tees"]',
            '["tee","t-shirt","tshirt","printed","embroidery","oversized"]',
            '["denim"]',
            '["denim","jeans","cargo","baggy","wide-leg","straight","distressed"]',
            'Complete Your Look',
            'Pair your tee with the perfect denim.',
            10,
            1,
            'System'
          ),
          (
            'rule_denim_to_tees',
            'Denim -> T-Shirts',
            '["denim"]',
            '["denim","jeans","cargo","wide-leg","baggy","straight","distressed"]',
            '["classic-tees","essential-tees","heavyweight-tees","oversized-tees","printed-tees","embroidered-tees","t-shirts","tees"]',
            '["tee","t-shirt","tshirt","printed","embroidery","oversized"]',
            'Style It With',
            'Find the perfect tee to match your denim.',
            20,
            1,
            'System'
          )
          ON CONFLICT (id) DO NOTHING
        `;
        await sql`
          CREATE TABLE IF NOT EXISTS recommendation_events (
            id TEXT PRIMARY KEY,
            event_type TEXT NOT NULL,
            context_type TEXT NOT NULL DEFAULT 'empty_bag',
            product_id TEXT,
            variant_id TEXT,
            order_id TEXT,
            session_id TEXT,
            revenue_amount REAL NOT NULL DEFAULT 0,
            quantity INTEGER NOT NULL DEFAULT 1,
            device_type TEXT DEFAULT 'desktop',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
          )
        `;
        try {
          await (sql as any).query(`ALTER TABLE order_items ADD COLUMN recommended_source TEXT`);
        } catch {
          /* recommended_source already exists */
        }
      } catch {
        /* popup & bag recommendation setup handled */
      }
    } catch {
      /* tables or columns setup handled */
    }
    _schemaInitialized = true;
  } catch (err) {
    console.warn("[DB] ensureDbSchema warning:", err);
  }
}

export { FALLBACK_PRODUCTS };
