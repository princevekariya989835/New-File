import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth-middleware";
import { assertAdmin, assertPermission, assertSuperAdmin, logAudit } from "@/lib/admin-utils";
import { ensureDbSchema, ensureStoreSettingsSchema, getSql } from "@/lib/db";
import { invalidatePublicWebsiteConfigCache } from "@/lib/website-config.functions";
import { invalidateCatalogCache } from "@/lib/catalog";
import { sendAdminTestEmail } from "@/lib/email";

export type StoreSettings = {
  id: string;
  storeName: string;
  storeLogo: string;
  storeEmail: string;
  storePhone: string;
  storeAddress: string;
  businessGstin: string;
  currencySymbol: string;
  currencyCode: string;
  timezone: string;
  dateFormat: string;
  timeFormat: string;
  country: string;
  language: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  orderNotifications: boolean;
  lowStockNotifications: boolean;
  returnNotifications: boolean;
  reviewNotifications: boolean;
  paymentNotifications: boolean;
  shippingNotifications: boolean;
  notificationEmail: string;
  appearanceTheme: "dark" | "light" | "system";
  freeShippingThreshold: number;
  standardShippingCharge: number;
  expressShippingCharge: number;
  codEnabled: boolean;
  codExtraCharge: number;
  upiEnabled: boolean;
  cardEnabled: boolean;
  netbankingEnabled: boolean;
  walletEnabled: boolean;
  legalBusinessName?: string;
  sellerPan?: string;
  sellerState?: string;
  sellerStateCode?: string;
  sellerPincode?: string;
  isGstRegistered?: boolean;
  defaultHsnCode?: string;
  defaultGstRate?: number;
  authorizedSignatoryName?: string;
  invoicePrefix?: string;
  invoiceNotes?: string;
  updatedAt: string;
  updatedBy: string;
};

// SHA-256 password hashing
async function hashSettingsPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password + "_riotous_salt_2026");
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

// In-memory cache for store settings (60s TTL)
let _storeSettingsCache: { data: StoreSettings; timestamp: number } | null = null;
const STORE_SETTINGS_CACHE_TTL = 60_000;

export function invalidateStoreSettingsCache() {
  _storeSettingsCache = null;
}

function toBool(v: unknown, fallback: boolean): boolean {
  if (v === undefined || v === null) return fallback;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  const s = String(v).toLowerCase().trim();
  if (s === "0" || s === "false" || s === "no" || s === "off" || s === "") return false;
  if (s === "1" || s === "true" || s === "yes" || s === "on") return true;
  return fallback;
}

function toFiniteNumber(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  id: "default",
  storeName: "RIOTOUS",
  storeLogo: "",
  storeEmail: "support@riotous.store",
  storePhone: "+91 90998 66791",
  storeAddress: "Plot 42, Streetwear District, Surat, Gujarat 395006, India",
  businessGstin: "24AAAAA0000A1Z5",
  currencySymbol: "₹",
  currencyCode: "INR",
  timezone: "Asia/Kolkata",
  dateFormat: "DD/MM/YYYY",
  timeFormat: "12h",
  country: "India",
  language: "en",
  maintenanceMode: false,
  maintenanceMessage: "We are currently updating the store. Please check back shortly.",
  orderNotifications: true,
  lowStockNotifications: true,
  returnNotifications: true,
  reviewNotifications: true,
  paymentNotifications: true,
  shippingNotifications: true,
  notificationEmail: "support@riotous.store",
  appearanceTheme: "dark",
  freeShippingThreshold: 1499,
  standardShippingCharge: 99,
  expressShippingCharge: 199,
  codEnabled: true,
  codExtraCharge: 0,
  upiEnabled: true,
  cardEnabled: true,
  netbankingEnabled: true,
  walletEnabled: true,
  legalBusinessName: "RIOTOUS Brandworks",
  sellerPan: "",
  sellerState: "Gujarat",
  sellerStateCode: "24",
  sellerPincode: "395006",
  isGstRegistered: false,
  defaultHsnCode: "6109",
  defaultGstRate: 5,
  authorizedSignatoryName: "Authorized Signatory",
  invoicePrefix: "RIO",
  invoiceNotes:
    "1. Goods once sold are eligible for return/exchange within 7 days as per RIOTOUS policy.\n2. Subject to Surat jurisdiction.",
  updatedAt: new Date().toISOString(),
  updatedBy: "Admin",
};

export type PublicStoreSettings = Pick<
  StoreSettings,
  | "storeName"
  | "storeEmail"
  | "storePhone"
  | "storeAddress"
  | "currencySymbol"
  | "currencyCode"
  | "maintenanceMode"
  | "maintenanceMessage"
  | "freeShippingThreshold"
  | "standardShippingCharge"
  | "expressShippingCharge"
  | "codEnabled"
  | "codExtraCharge"
  | "upiEnabled"
  | "cardEnabled"
  | "netbankingEnabled"
  | "walletEnabled"
  | "defaultGstRate"
>;

/**
 * Safely reads public storefront/checkout settings with full fallback to defaults.
 */
export const getPublicStoreSettingsServerFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicStoreSettings> => {
    try {
      await ensureStoreSettingsSchema();
      const sql = getSql();
      const rows = await sql`SELECT * FROM store_settings WHERE id = 'default' LIMIT 1`;
      const s = rows && rows.length > 0 ? mapRowToSettings(rows[0]) : DEFAULT_STORE_SETTINGS;
      return {
        storeName: s.storeName,
        storeEmail: s.storeEmail,
        storePhone: s.storePhone,
        storeAddress: s.storeAddress,
        currencySymbol: s.currencySymbol,
        currencyCode: s.currencyCode,
        maintenanceMode: s.maintenanceMode,
        maintenanceMessage: s.maintenanceMessage,
        freeShippingThreshold: s.freeShippingThreshold,
        standardShippingCharge: s.standardShippingCharge,
        expressShippingCharge: s.expressShippingCharge,
        codEnabled: s.codEnabled,
        codExtraCharge: s.codExtraCharge,
        upiEnabled: s.upiEnabled,
        cardEnabled: s.cardEnabled,
        netbankingEnabled: s.netbankingEnabled,
        walletEnabled: s.walletEnabled,
        defaultGstRate: s.defaultGstRate ?? 5,
      };
    } catch {
      return {
        storeName: DEFAULT_STORE_SETTINGS.storeName,
        storeEmail: DEFAULT_STORE_SETTINGS.storeEmail,
        storePhone: DEFAULT_STORE_SETTINGS.storePhone,
        storeAddress: DEFAULT_STORE_SETTINGS.storeAddress,
        currencySymbol: DEFAULT_STORE_SETTINGS.currencySymbol,
        currencyCode: DEFAULT_STORE_SETTINGS.currencyCode,
        maintenanceMode: DEFAULT_STORE_SETTINGS.maintenanceMode,
        maintenanceMessage: DEFAULT_STORE_SETTINGS.maintenanceMessage,
        freeShippingThreshold: DEFAULT_STORE_SETTINGS.freeShippingThreshold,
        standardShippingCharge: DEFAULT_STORE_SETTINGS.standardShippingCharge,
        expressShippingCharge: DEFAULT_STORE_SETTINGS.expressShippingCharge,
        codEnabled: DEFAULT_STORE_SETTINGS.codEnabled,
        codExtraCharge: DEFAULT_STORE_SETTINGS.codExtraCharge,
        upiEnabled: DEFAULT_STORE_SETTINGS.upiEnabled,
        cardEnabled: DEFAULT_STORE_SETTINGS.cardEnabled,
        netbankingEnabled: DEFAULT_STORE_SETTINGS.netbankingEnabled,
        walletEnabled: DEFAULT_STORE_SETTINGS.walletEnabled,
        defaultGstRate: DEFAULT_STORE_SETTINGS.defaultGstRate ?? 5,
      };
    }
  },
);

export const getStoreSettings = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<StoreSettings> => {
    await assertAdmin(context, "settings", "view");

    if (_storeSettingsCache && Date.now() - _storeSettingsCache.timestamp < STORE_SETTINGS_CACHE_TTL) {
      return _storeSettingsCache.data;
    }

    try {
      await ensureDbSchema();
      await ensureStoreSettingsSchema();
      const sql = getSql();

      let rows = await sql`
        SELECT * FROM store_settings WHERE id = 'default' LIMIT 1
      `;

      if (!rows || rows.length === 0) {
        await sql`
          INSERT INTO store_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING
        `;
        rows = await sql`SELECT * FROM store_settings WHERE id = 'default' LIMIT 1`;
      }

      const res = mapRowToSettings(rows && rows.length > 0 ? rows[0] : {});
      _storeSettingsCache = { data: res, timestamp: Date.now() };
      return res;
    } catch (err: any) {
      console.error("[StoreSettings] Failed to load settings:", err);
      throw new Error(
        `Failed to load Store Settings from database: ${err?.message || "Unexpected database error"}`,
      );
    }
  });

function mapRowToSettings(r: any = {}): StoreSettings {
  const row = r && typeof r === "object" ? r : {};
  const theme = ["dark", "light", "system"].includes(String(row.appearance_theme || "").toLowerCase())
    ? (String(row.appearance_theme).toLowerCase() as "dark" | "light" | "system")
    : DEFAULT_STORE_SETTINGS.appearanceTheme;

  return {
    id: String(row.id || "default"),
    storeName: row.store_name || DEFAULT_STORE_SETTINGS.storeName,
    storeLogo: row.store_logo ?? "",
    storeEmail: row.store_email || DEFAULT_STORE_SETTINGS.storeEmail,
    storePhone: row.store_phone || DEFAULT_STORE_SETTINGS.storePhone,
    storeAddress: row.store_address || DEFAULT_STORE_SETTINGS.storeAddress,
    businessGstin: row.business_gstin ?? DEFAULT_STORE_SETTINGS.businessGstin,
    currencySymbol: row.currency_symbol || DEFAULT_STORE_SETTINGS.currencySymbol,
    currencyCode: row.currency_code || DEFAULT_STORE_SETTINGS.currencyCode,
    timezone: row.timezone || DEFAULT_STORE_SETTINGS.timezone,
    dateFormat: row.date_format || DEFAULT_STORE_SETTINGS.dateFormat,
    timeFormat: row.time_format || DEFAULT_STORE_SETTINGS.timeFormat,
    country: row.country || DEFAULT_STORE_SETTINGS.country,
    language: row.language || DEFAULT_STORE_SETTINGS.language,
    maintenanceMode: toBool(row.maintenance_mode, false),
    maintenanceMessage:
      row.maintenance_message || DEFAULT_STORE_SETTINGS.maintenanceMessage,
    orderNotifications: toBool(row.order_notifications, true),
    lowStockNotifications: toBool(row.low_stock_notifications, true),
    returnNotifications: toBool(row.return_notifications, true),
    reviewNotifications: toBool(row.review_notifications, true),
    paymentNotifications: toBool(row.payment_notifications, true),
    shippingNotifications: toBool(row.shipping_notifications, true),
    notificationEmail:
      row.notification_email || row.store_email || DEFAULT_STORE_SETTINGS.notificationEmail,
    appearanceTheme: theme,
    freeShippingThreshold: toFiniteNumber(
      row.free_shipping_threshold,
      DEFAULT_STORE_SETTINGS.freeShippingThreshold,
    ),
    standardShippingCharge: toFiniteNumber(
      row.standard_shipping_charge,
      DEFAULT_STORE_SETTINGS.standardShippingCharge,
    ),
    expressShippingCharge: toFiniteNumber(
      row.express_shipping_charge,
      DEFAULT_STORE_SETTINGS.expressShippingCharge,
    ),
    codEnabled: toBool(row.cod_enabled, true),
    codExtraCharge: toFiniteNumber(row.cod_extra_charge, 0),
    upiEnabled: toBool(row.upi_enabled, true),
    cardEnabled: toBool(row.card_enabled, true),
    netbankingEnabled: toBool(row.netbanking_enabled, true),
    walletEnabled: toBool(row.wallet_enabled, true),
    legalBusinessName:
      row.legal_business_name || row.store_name || DEFAULT_STORE_SETTINGS.legalBusinessName,
    sellerPan: row.seller_pan ?? "",
    sellerState: row.seller_state || DEFAULT_STORE_SETTINGS.sellerState,
    sellerStateCode: row.seller_state_code || DEFAULT_STORE_SETTINGS.sellerStateCode,
    sellerPincode: row.seller_pincode || DEFAULT_STORE_SETTINGS.sellerPincode,
    isGstRegistered: toBool(row.is_gst_registered, false),
    defaultHsnCode: row.default_hsn_code || DEFAULT_STORE_SETTINGS.defaultHsnCode,
    defaultGstRate: toFiniteNumber(row.default_gst_rate, 5),
    authorizedSignatoryName:
      row.authorized_signatory_name || DEFAULT_STORE_SETTINGS.authorizedSignatoryName,
    invoicePrefix: row.invoice_prefix || DEFAULT_STORE_SETTINGS.invoicePrefix,
    invoiceNotes: row.invoice_notes || DEFAULT_STORE_SETTINGS.invoiceNotes,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    updatedBy: row.updated_by || "Admin",
  };
}

/**
 * Update general store settings
 */
export const updateStoreSettings = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: Partial<StoreSettings>) => d ?? {})
  .handler(async ({ data, context }) => {
    await assertPermission(context, "settings", "edit");
    await ensureDbSchema();
    await ensureStoreSettingsSchema();
    const sql = getSql();

    const actorName = (context as any).user?.fullName || (context as any).user?.email || "Admin";

    // Read existing row to preserve fields omitted from partial updates
    let existing = DEFAULT_STORE_SETTINGS;
    try {
      const existingRows = await sql`SELECT * FROM store_settings WHERE id = 'default' LIMIT 1`;
      if (existingRows && existingRows.length > 0) {
        existing = mapRowToSettings(existingRows[0]);
      }
    } catch {
      existing = DEFAULT_STORE_SETTINGS;
    }

    const merged: StoreSettings = {
      ...existing,
      storeName:
        data.storeName !== undefined
          ? String(data.storeName).trim() || DEFAULT_STORE_SETTINGS.storeName
          : existing.storeName,
      storeLogo: data.storeLogo !== undefined ? String(data.storeLogo) : existing.storeLogo,
      storeEmail:
        data.storeEmail !== undefined ? String(data.storeEmail).trim() : existing.storeEmail,
      storePhone:
        data.storePhone !== undefined ? String(data.storePhone).trim() : existing.storePhone,
      storeAddress:
        data.storeAddress !== undefined ? String(data.storeAddress).trim() : existing.storeAddress,
      businessGstin:
        data.businessGstin !== undefined
          ? String(data.businessGstin).trim().toUpperCase()
          : existing.businessGstin,
      currencySymbol:
        data.currencySymbol !== undefined
          ? String(data.currencySymbol).trim() || "₹"
          : existing.currencySymbol,
      currencyCode:
        data.currencyCode !== undefined
          ? String(data.currencyCode).trim().toUpperCase() || "INR"
          : existing.currencyCode,
      timezone: data.timezone ?? existing.timezone,
      dateFormat: data.dateFormat ?? existing.dateFormat,
      timeFormat: data.timeFormat ?? existing.timeFormat,
      country: data.country ?? existing.country,
      language: data.language ?? existing.language,
      maintenanceMode:
        data.maintenanceMode !== undefined ? Boolean(data.maintenanceMode) : existing.maintenanceMode,
      maintenanceMessage:
        data.maintenanceMessage !== undefined
          ? String(data.maintenanceMessage).trim()
          : existing.maintenanceMessage,
      orderNotifications:
        data.orderNotifications !== undefined
          ? Boolean(data.orderNotifications)
          : existing.orderNotifications,
      lowStockNotifications:
        data.lowStockNotifications !== undefined
          ? Boolean(data.lowStockNotifications)
          : existing.lowStockNotifications,
      returnNotifications:
        data.returnNotifications !== undefined
          ? Boolean(data.returnNotifications)
          : existing.returnNotifications,
      reviewNotifications:
        data.reviewNotifications !== undefined
          ? Boolean(data.reviewNotifications)
          : existing.reviewNotifications,
      paymentNotifications:
        data.paymentNotifications !== undefined
          ? Boolean(data.paymentNotifications)
          : existing.paymentNotifications,
      shippingNotifications:
        data.shippingNotifications !== undefined
          ? Boolean(data.shippingNotifications)
          : existing.shippingNotifications,
      notificationEmail:
        data.notificationEmail !== undefined
          ? String(data.notificationEmail).trim()
          : existing.notificationEmail,
      appearanceTheme: data.appearanceTheme ?? existing.appearanceTheme,
      freeShippingThreshold: toFiniteNumber(
        data.freeShippingThreshold,
        existing.freeShippingThreshold,
      ),
      standardShippingCharge: toFiniteNumber(
        data.standardShippingCharge,
        existing.standardShippingCharge,
      ),
      expressShippingCharge: toFiniteNumber(
        data.expressShippingCharge,
        existing.expressShippingCharge,
      ),
      codEnabled: data.codEnabled !== undefined ? Boolean(data.codEnabled) : existing.codEnabled,
      codExtraCharge: toFiniteNumber(data.codExtraCharge, existing.codExtraCharge),
      upiEnabled: data.upiEnabled !== undefined ? Boolean(data.upiEnabled) : existing.upiEnabled,
      cardEnabled: data.cardEnabled !== undefined ? Boolean(data.cardEnabled) : existing.cardEnabled,
      netbankingEnabled:
        data.netbankingEnabled !== undefined
          ? Boolean(data.netbankingEnabled)
          : existing.netbankingEnabled,
      walletEnabled:
        data.walletEnabled !== undefined ? Boolean(data.walletEnabled) : existing.walletEnabled,
      legalBusinessName:
        data.legalBusinessName !== undefined
          ? String(data.legalBusinessName).trim()
          : existing.legalBusinessName ?? DEFAULT_STORE_SETTINGS.legalBusinessName,
      sellerPan:
        data.sellerPan !== undefined
          ? String(data.sellerPan).trim().toUpperCase()
          : existing.sellerPan ?? "",
      sellerState: data.sellerState ?? existing.sellerState ?? "Gujarat",
      sellerStateCode: data.sellerStateCode ?? existing.sellerStateCode ?? "24",
      sellerPincode:
        data.sellerPincode !== undefined
          ? String(data.sellerPincode).trim()
          : existing.sellerPincode ?? "395006",
      isGstRegistered:
        data.isGstRegistered !== undefined
          ? Boolean(data.isGstRegistered)
          : Boolean(existing.isGstRegistered),
      defaultHsnCode:
        data.defaultHsnCode !== undefined
          ? String(data.defaultHsnCode).trim()
          : existing.defaultHsnCode ?? "6109",
      defaultGstRate: toFiniteNumber(data.defaultGstRate, existing.defaultGstRate ?? 5),
      authorizedSignatoryName:
        data.authorizedSignatoryName !== undefined
          ? String(data.authorizedSignatoryName).trim()
          : existing.authorizedSignatoryName ?? "Authorized Signatory",
      invoicePrefix:
        data.invoicePrefix !== undefined
          ? String(data.invoicePrefix).trim().toUpperCase() || "RIO"
          : existing.invoicePrefix ?? "RIO",
      invoiceNotes:
        data.invoiceNotes !== undefined
          ? String(data.invoiceNotes)
          : existing.invoiceNotes ?? DEFAULT_STORE_SETTINGS.invoiceNotes,
      updatedAt: new Date().toISOString(),
      updatedBy: actorName,
    };

    // Validate email format
    if (merged.storeEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(merged.storeEmail)) {
      throw new Error("Please enter a valid store email address.");
    }
    if (merged.notificationEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(merged.notificationEmail)) {
      throw new Error("Please enter a valid notification email address.");
    }

    const executeUpsert = async (useNativeBooleans: boolean) => {
      const flag = (v: boolean) => (useNativeBooleans ? v : v ? 1 : 0);
      await sql`
        INSERT INTO store_settings (
          id,
          store_name,
          store_logo,
          store_email,
          store_phone,
          store_address,
          business_gstin,
          currency_symbol,
          currency_code,
          timezone,
          date_format,
          time_format,
          country,
          language,
          maintenance_mode,
          maintenance_message,
          order_notifications,
          low_stock_notifications,
          return_notifications,
          review_notifications,
          payment_notifications,
          shipping_notifications,
          notification_email,
          appearance_theme,
          free_shipping_threshold,
          standard_shipping_charge,
          express_shipping_charge,
          cod_enabled,
          cod_extra_charge,
          upi_enabled,
          card_enabled,
          netbanking_enabled,
          wallet_enabled,
          legal_business_name,
          seller_pan,
          seller_state,
          seller_state_code,
          seller_pincode,
          is_gst_registered,
          default_hsn_code,
          default_gst_rate,
          authorized_signatory_name,
          invoice_prefix,
          invoice_notes,
          updated_at,
          updated_by
        ) VALUES (
          'default',
          ${merged.storeName},
          ${merged.storeLogo},
          ${merged.storeEmail},
          ${merged.storePhone},
          ${merged.storeAddress},
          ${merged.businessGstin},
          ${merged.currencySymbol},
          ${merged.currencyCode},
          ${merged.timezone},
          ${merged.dateFormat},
          ${merged.timeFormat},
          ${merged.country},
          ${merged.language},
          ${flag(merged.maintenanceMode)},
          ${merged.maintenanceMessage},
          ${flag(merged.orderNotifications)},
          ${flag(merged.lowStockNotifications)},
          ${flag(merged.returnNotifications)},
          ${flag(merged.reviewNotifications)},
          ${flag(merged.paymentNotifications)},
          ${flag(merged.shippingNotifications)},
          ${merged.notificationEmail},
          ${merged.appearanceTheme},
          ${merged.freeShippingThreshold},
          ${merged.standardShippingCharge},
          ${merged.expressShippingCharge},
          ${flag(merged.codEnabled)},
          ${merged.codExtraCharge},
          ${flag(merged.upiEnabled)},
          ${flag(merged.cardEnabled)},
          ${flag(merged.netbankingEnabled)},
          ${flag(merged.walletEnabled)},
          ${merged.legalBusinessName ?? "RIOTOUS Brandworks"},
          ${merged.sellerPan ?? ""},
          ${merged.sellerState ?? "Gujarat"},
          ${merged.sellerStateCode ?? "24"},
          ${merged.sellerPincode ?? "395006"},
          ${flag(Boolean(merged.isGstRegistered))},
          ${merged.defaultHsnCode ?? "6109"},
          ${merged.defaultGstRate ?? 5},
          ${merged.authorizedSignatoryName ?? "Authorized Signatory"},
          ${merged.invoicePrefix ?? "RIO"},
          ${merged.invoiceNotes ?? DEFAULT_STORE_SETTINGS.invoiceNotes},
          NOW(),
          ${actorName}
        )
        ON CONFLICT (id) DO UPDATE SET
          store_name = EXCLUDED.store_name,
          store_logo = EXCLUDED.store_logo,
          store_email = EXCLUDED.store_email,
          store_phone = EXCLUDED.store_phone,
          store_address = EXCLUDED.store_address,
          business_gstin = EXCLUDED.business_gstin,
          currency_symbol = EXCLUDED.currency_symbol,
          currency_code = EXCLUDED.currency_code,
          timezone = EXCLUDED.timezone,
          date_format = EXCLUDED.date_format,
          time_format = EXCLUDED.time_format,
          country = EXCLUDED.country,
          language = EXCLUDED.language,
          maintenance_mode = EXCLUDED.maintenance_mode,
          maintenance_message = EXCLUDED.maintenance_message,
          order_notifications = EXCLUDED.order_notifications,
          low_stock_notifications = EXCLUDED.low_stock_notifications,
          return_notifications = EXCLUDED.return_notifications,
          review_notifications = EXCLUDED.review_notifications,
          payment_notifications = EXCLUDED.payment_notifications,
          shipping_notifications = EXCLUDED.shipping_notifications,
          notification_email = EXCLUDED.notification_email,
          appearance_theme = EXCLUDED.appearance_theme,
          free_shipping_threshold = EXCLUDED.free_shipping_threshold,
          standard_shipping_charge = EXCLUDED.standard_shipping_charge,
          express_shipping_charge = EXCLUDED.express_shipping_charge,
          cod_enabled = EXCLUDED.cod_enabled,
          cod_extra_charge = EXCLUDED.cod_extra_charge,
          upi_enabled = EXCLUDED.upi_enabled,
          card_enabled = EXCLUDED.card_enabled,
          netbanking_enabled = EXCLUDED.netbanking_enabled,
          wallet_enabled = EXCLUDED.wallet_enabled,
          legal_business_name = EXCLUDED.legal_business_name,
          seller_pan = EXCLUDED.seller_pan,
          seller_state = EXCLUDED.seller_state,
          seller_state_code = EXCLUDED.seller_state_code,
          seller_pincode = EXCLUDED.seller_pincode,
          is_gst_registered = EXCLUDED.is_gst_registered,
          default_hsn_code = EXCLUDED.default_hsn_code,
          default_gst_rate = EXCLUDED.default_gst_rate,
          authorized_signatory_name = EXCLUDED.authorized_signatory_name,
          invoice_prefix = EXCLUDED.invoice_prefix,
          invoice_notes = EXCLUDED.invoice_notes,
          updated_at = NOW(),
          updated_by = EXCLUDED.updated_by
      `;
    };

    try {
      await executeUpsert(false);
    } catch (err: any) {
      const msg = String(err?.message || "").toLowerCase();
      if (msg.includes("is of type boolean") || msg.includes("boolean")) {
        await executeUpsert(true);
      } else {
        console.error("[StoreSettings] Failed to update store_settings:", err);
        throw new Error(`Unable to save Store Settings: ${err?.message || "Database write failed"}`);
      }
    }

    await logAudit(
      context,
      "Store settings updated",
      "Settings",
      "default",
      {
        storeName: merged.storeName,
        currencyCode: merged.currencyCode,
        maintenanceMode: merged.maintenanceMode,
      },
      {
        module: "settings",
        targetName: merged.storeName || "Store Settings",
      },
    );

    invalidatePublicWebsiteConfigCache();
    invalidateCatalogCache();
    invalidateStoreSettingsCache();

    // Re-read saved row to confirm persistence
    let saved = merged;
    try {
      const verified = await sql`SELECT * FROM store_settings WHERE id = 'default' LIMIT 1`;
      if (verified && verified.length > 0) {
        saved = mapRowToSettings(verified[0]);
      }
    } catch {
      /* fallback to merged */
    }
    _storeSettingsCache = { data: saved, timestamp: Date.now() };

    return { ok: true, message: "Settings saved successfully.", settings: saved };
  });

/**
 * Update personal staff account profile
 */
export const updateAccountProfile = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { fullName: string; phone?: string | null; avatar?: string | null }) => ({
    fullName: String(d.fullName || "").trim(),
    phone: d.phone ? String(d.phone).trim() : null,
    avatar: d.avatar ? String(d.avatar).trim() : null,
  }))
  .handler(async ({ data, context }) => {
    await ensureDbSchema();
    const sql = getSql();

    if (!data.fullName) throw new Error("Full name is required.");

    try {
      await sql`
        UPDATE profiles
        SET full_name = ${data.fullName},
            phone = ${data.phone},
            avatar = ${data.avatar},
            updated_at = NOW()
        WHERE id = ${(context as any).userId}
      `;
    } catch {
      await sql`
        UPDATE profiles
        SET full_name = ${data.fullName},
            phone = ${data.phone},
            updated_at = NOW()
        WHERE id = ${(context as any).userId}
      `;
    }

    await logAudit(
      context,
      "Account profile updated",
      "Staff",
      (context as any).userId,
      { fullName: data.fullName },
      { module: "staff", targetName: data.fullName },
    );

    return { ok: true, message: "Profile updated successfully." };
  });

/**
 * Change current staff user's password with current password verification
 */
export const changeAccountPassword = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(
    (d: { currentPassword: string; newPassword: string; confirmPassword: string }) => ({
      currentPassword: String(d.currentPassword || ""),
      newPassword: String(d.newPassword || ""),
      confirmPassword: String(d.confirmPassword || ""),
    }),
  )
  .handler(async ({ data, context }) => {
    await ensureDbSchema();
    const sql = getSql();

    if (!data.currentPassword) throw new Error("Current password is required.");
    if (!data.newPassword || data.newPassword.length < 6) {
      throw new Error("New password must be at least 6 characters.");
    }
    if (data.newPassword !== data.confirmPassword) {
      throw new Error("New password and confirm password do not match.");
    }

    const rows = await sql`
      SELECT id, password_hash, email FROM profiles WHERE id = ${(context as any).userId} LIMIT 1
    `;
    if (rows.length === 0) throw new Error("Account not found.");

    const currentHash = await hashSettingsPassword(data.currentPassword);
    if (rows[0].password_hash !== currentHash) {
      throw new Error("Current password is incorrect.");
    }

    const newHash = await hashSettingsPassword(data.newPassword);
    await sql`
      UPDATE profiles
      SET password_hash = ${newHash}, updated_at = NOW()
      WHERE id = ${(context as any).userId}
    `;

    await logAudit(
      context,
      "Password changed by user",
      "Staff",
      (context as any).userId,
      { email: rows[0].email },
      { module: "staff", targetName: "Account Password" },
    );

    return { ok: true, message: "Password changed successfully." };
  });

/**
 * Export store data (Products, Orders, Customers, Inventory, Audit Log)
 */
export const exportStoreData = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(
    (d: {
      dataType: "products" | "orders" | "customers" | "inventory" | "audit";
      format: "json" | "csv";
    }) => ({
      dataType: d.dataType,
      format: d.format || "json",
    }),
  )
  .handler(async ({ data, context }) => {
    await assertPermission(context, "settings", "view");
    await ensureDbSchema();
    const sql = getSql();

    let rawData: any[] = [];
    const filename = `riotous_${data.dataType}_${new Date().toISOString().slice(0, 10)}`;

    if (data.dataType === "products") {
      rawData = await sql`
        SELECT id, name, slug, price, currency, category, stock_quantity, is_active, tags, created_at
        FROM products
        ORDER BY created_at DESC
      `;
    } else if (data.dataType === "orders") {
      rawData = await sql`
        SELECT id, order_number, shipping_name, shipping_email, shipping_phone, total_amount, currency, status, payment_status, payment_method, created_at
        FROM orders
        ORDER BY created_at DESC
      `;
    } else if (data.dataType === "customers") {
      rawData = await sql`
        SELECT id, email, full_name, role, phone, status, last_login_at, created_at
        FROM profiles
        ORDER BY created_at DESC
      `;
    } else if (data.dataType === "inventory") {
      rawData = await sql`
        SELECT pv.id, pv.product_id, p.name as product_name, pv.size, pv.color, pv.sku, pv.stock_quantity, pv.reserved_stock
        FROM product_variants pv
        LEFT JOIN products p ON pv.product_id = p.id
        ORDER BY pv.created_at DESC
      `;
    } else if (data.dataType === "audit") {
      rawData = await sql`
        SELECT id, actor_email, action, entity_type, entity_id, module, target_name, details, created_at
        FROM admin_audit_log
        ORDER BY created_at DESC
        LIMIT 1000
      `;
    }

    await logAudit(
      context,
      `Exported ${data.dataType} data (${data.format.toUpperCase()})`,
      "Settings",
      data.dataType,
      { count: rawData.length, format: data.format },
      { module: "settings", targetName: `Export: ${data.dataType}` },
    );

    if (data.format === "csv") {
      if (rawData.length === 0) {
        return { data: "", filename: `${filename}.csv`, count: 0 };
      }
      const headers = Object.keys(rawData[0]);
      const csvRows = [
        headers.join(","),
        ...rawData.map((row) =>
          headers
            .map((h) => {
              const val = row[h];
              if (val === null || val === undefined) return '""';
              const str = typeof val === "object" ? JSON.stringify(val) : String(val);
              return `"${str.replace(/"/g, '""')}"`;
            })
            .join(","),
        ),
      ];
      return {
        data: csvRows.join("\n"),
        filename: `${filename}.csv`,
        count: rawData.length,
      };
    }

    return {
      data: JSON.stringify(rawData, null, 2),
      filename: `${filename}.json`,
      count: rawData.length,
    };
  });

/**
 * Danger zone: Toggle Store Maintenance Mode
 */
export const toggleMaintenanceMode = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { enabled: boolean; message?: string }) => ({
    enabled: Boolean(d.enabled),
    message: d.message ? String(d.message).trim() : undefined,
  }))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    await ensureDbSchema();
    await ensureStoreSettingsSchema();
    const sql = getSql();
    const actorName = (context as any).user?.fullName || (context as any).user?.email || "Super Admin";
    const msg = data.message || DEFAULT_STORE_SETTINGS.maintenanceMessage;

    const runMaint = async (useNativeBool: boolean) => {
      const mFlag = useNativeBool ? data.enabled : data.enabled ? 1 : 0;
      await sql`
        INSERT INTO store_settings (id, maintenance_mode, maintenance_message, updated_at, updated_by)
        VALUES ('default', ${mFlag}, ${msg}, NOW(), ${actorName})
        ON CONFLICT (id) DO UPDATE SET
          maintenance_mode = EXCLUDED.maintenance_mode,
          maintenance_message = COALESCE(EXCLUDED.maintenance_message, store_settings.maintenance_message),
          updated_at = NOW(),
          updated_by = EXCLUDED.updated_by
      `;
    };

    try {
      await runMaint(false);
    } catch (err: any) {
      if (String(err?.message || "").toLowerCase().includes("boolean")) {
        await runMaint(true);
      } else {
        throw err;
      }
    }

    await logAudit(
      context,
      data.enabled ? "Enabled store maintenance mode" : "Disabled store maintenance mode",
      "Settings",
      "default",
      { maintenanceMode: data.enabled, message: data.message },
      { module: "settings", targetName: "Maintenance Mode" },
    );

    invalidatePublicWebsiteConfigCache();
    invalidateStoreSettingsCache();

    return {
      ok: true,
      maintenanceMode: data.enabled,
      message: data.enabled
        ? "Store is now in Maintenance Mode."
        : "Store is now LIVE and accessible to customers.",
    };
  });

/**
 * Diagnostic: Send a test email via Brevo to verify edge worker delivery end-to-end
 */
export const adminSendTestEmailServerFn = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { recipientEmail: string }) => ({
    recipientEmail: String(d.recipientEmail || "").trim().toLowerCase(),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);

    if (!data.recipientEmail || !data.recipientEmail.includes("@")) {
      return { success: false, error: "Valid recipient email address is required" };
    }

    const result = await sendAdminTestEmail(data.recipientEmail);

    await logAudit(
      context,
      `Dispatched Brevo test email to ${data.recipientEmail} (${result.sent ? "Sent" : "Failed"})`,
      "Settings",
      "brevo_test",
      { recipient: data.recipientEmail, sent: result.sent, messageId: result.messageId, reason: result.reason },
      { module: "settings", targetName: "Brevo Email Test" },
    );

    return {
      success: result.sent,
      messageId: result.messageId,
      error: result.reason,
    };
  });

/**
 * Diagnostic: Fetch the latest 50 email audit logs
 */
export const adminGetEmailLogsServerFn = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context, "settings", "view");
    await ensureDbSchema();
    const sql = getSql();

    try {
      const logs = await sql`
        SELECT id, email_type, recipient, sender, status, provider_message_id, error_message, created_at, sent_at
        FROM email_logs
        ORDER BY created_at DESC
        LIMIT 50
      `;

      return {
        success: true,
        logs: logs.map((l: any) => ({
          id: String(l.id),
          eventType: String(l.email_type || l.event_type || ""),
          recipientEmail: String(l.recipient || l.recipient_email || ""),
          subject: String(l.subject || l.email_type || l.sender || "Transactional Email"),
          status: String(l.status || ""),
          messageId: l.provider_message_id ? String(l.provider_message_id) : l.message_id ? String(l.message_id) : null,
          errorMessage: l.error_message ? String(l.error_message) : null,
          createdAt: l.created_at ? new Date(l.created_at).toISOString() : "",
          sentAt: l.sent_at ? new Date(l.sent_at).toISOString() : null,
        })),
      };
    } catch (err: any) {
      console.warn("[Admin Email Logs] Failed to retrieve email logs:", err);
      return { success: false, logs: [], error: err?.message || "Failed to load email logs" };
    }
  });
