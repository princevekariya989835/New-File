import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth-middleware";
import {
  ARCHIVED_TAG,
  assertAdmin,
  logAudit,
  normalizeProductInput,
  slugify,
  syncProductVariants,
  type ProductInput,
} from "@/lib/admin-utils";
import { ensureDbSchema, getSql } from "@/lib/db";
import { invalidateCatalogCache } from "@/lib/catalog";
import { invalidateAdminDashboardCache } from "@/lib/admin-dashboard.functions";
import { logServerSyncEvent } from "@/lib/server-logger";
import {
  sendOrderShipped,
  sendOrderDelivered,
  sendPaymentConfirmation,
  sendOrderCancelled,
  sendRefundProcessed,
} from "@/lib/email";
import {
  addInventory,
  removeInventory,
  setInventory,
  listInventoryTransactions,
  restoreOrderInventory,
  type InventoryTransactionRecord,
} from "@/lib/inventory.service";
import { resolveOrderItemImage } from "@/lib/orders.functions";
import type { ProductHighlight, ProductSpecification, ProductColorVariant } from "@/lib/catalog";

export type {
  ProductInput,
  InventoryTransactionRecord,
  ProductHighlight,
  ProductSpecification,
  ProductColorVariant,
};

export type AdminProduct = {
  id: string;
  title: string;
  name: string;
  handle: string;
  slug?: string;
  sku?: string | null;
  status: "ACTIVE" | "DRAFT";
  totalInventory: number;
  featuredImage: string | null;
  images: string[];
  price: string;
  mrp?: string | null;
  isTaxInclusive?: boolean;
  description: string | null;
  detailsHtml?: string | null;
  highlights?: ProductHighlight[];
  specifications?: ProductSpecification[];
  offers?: any[];
  features?: string[];
  careInstructions?: string[];
  manufacturingInfo?: Record<string, any>;
  sizeMeasurements?: any[];
  sizes: string[];
  colors: string[];
  colorVariants?: ProductColorVariant[];
  tags: string[];
  category: string | null;
  subcategory?: string | null;
  collection?: string | null;
  fit?: string | null;
  department: "men" | "women" | "unisex";
  productionType?: "dtf" | "embroidery";
  production_type?: "dtf" | "embroidery";
  isFeatured?: boolean;
  isBestSeller?: boolean;
  isLimitedEdition?: boolean;
  sizeStock?: Record<string, number>;
  frontShowcaseImage?: string | null;
  backShowcaseImage?: string | null;
  frontShowcaseTitle?: string | null;
  frontShowcaseSubtitle?: string | null;
  backShowcaseTitle?: string | null;
  backShowcaseSubtitle?: string | null;
};

export type AdminOrderItem = {
  id: string;
  product_id: string | null;
  product_name: string;
  product_image: string | null;
  quantity: number;
  price: number;
  selected_size: string | null;
  selected_color: string | null;
  subtotal: number;
  design_submission_id: string | null;
  design_preview: string | null;
  design_preview_images: Record<string, string> | null;
};

export type AdminOrder = {
  id: string;
  order_number: string;
  created_at: string;
  total_amount: number;
  subtotal: number;
  discount_amount: number;
  discount_code: string | null;
  shipping_charge: number;
  tax_amount: number;
  currency: string;
  status: string;
  payment_status: string;
  payment_method: string;
  stock_state: string;
  shipping_name: string;
  shipping_email: string;
  shipping_phone: string | null;
  shipping_address: string;
  billing_address: string | null;
  courier_name: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  admin_notes: string | null;
  razorpay_order_id?: string | null;
  razorpay_payment_id?: string | null;
  paid_at?: string | null;
  zippyy_order_id?: string | null;
  shipping_label_url?: string | null;
  invoice_number?: string | null;
  invoice_date?: string | null;
  deleted_at?: string | null;
  deleted_by?: string | null;
  deleted_reason?: string | null;
  is_paid_protected?: boolean;
  items: AdminOrderItem[];
};

export const ORDER_STATUSES = [
  "Pending",
  "Confirmed",
  "Processing",
  "Packed",
  "Shipped",
  "Out for Delivery",
  "Delivered",
  "Cancelled",
  "Returned",
  "Refunded",
] as const;

export const PAYMENT_STATUSES = ["Pending", "Paid", "Failed", "Refunded"] as const;

export const checkIsAdmin = createServerFn({ method: "GET" })
  .inputValidator((d?: { token?: string }) => ({
    token: typeof d?.token === "string" ? d.token : undefined,
  }))
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<boolean> => {
    return Boolean((context as any).isAdmin);
  });

let _adminProductsCache: { data: AdminProduct[]; timestamp: number } | null = null;
const ADMIN_PRODUCTS_CACHE_TTL = 30_000;

export function invalidateAdminProductsCache() {
  _adminProductsCache = null;
}

export const adminListProducts = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<AdminProduct[]> => {
    if (_adminProductsCache && Date.now() - _adminProductsCache.timestamp < ADMIN_PRODUCTS_CACHE_TTL) {
      return _adminProductsCache.data;
    }

    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();

    let rows: any[] = [];
    const sizeStockByProd = new Map<string, Record<string, number>>();

    try {
      rows = await sql`
        SELECT 
          p.id, p.name, p.slug, p.description, p.details_html, p.price, p.mrp, p.compare_at_price, p.is_tax_inclusive,
          p.images, p.sizes, p.colors, p.color_variants, p.tags, p.stock_quantity, p.is_active, p.category,
          p.department, p.subcategory, p.collection, p.fit, p.is_featured, p.is_best_seller, p.is_limited_edition, p.production_type,
          p.features, p.care_instructions, p.manufacturing_info, p.size_measurements,
          p.sku, p.front_showcase_image, p.back_showcase_image, p.front_showcase_title, p.front_showcase_subtitle, p.back_showcase_title, p.back_showcase_subtitle,
          COALESCE(
            (
              SELECT jsonb_agg(jsonb_build_object(
                'size', v.size,
                'stock_quantity', v.stock_quantity
              ))
              FROM product_variants v
              WHERE v.product_id::text = p.id::text
            ),
            '[]'::jsonb
          ) AS variants,
          COALESCE(
            (
              SELECT jsonb_agg(jsonb_build_object(
                'id', h.id,
                'imageUrl', h.image_url,
                'title', h.title,
                'description', h.description,
                'displayOrder', h.display_order,
                'isActive', h.is_active
              ) ORDER BY h.display_order ASC, h.created_at ASC)
              FROM product_highlights h
              WHERE h.product_id::text = p.id::text
            ),
            '[]'::jsonb
          ) AS highlights,
          COALESCE(
            (
              SELECT jsonb_agg(jsonb_build_object(
                'id', s.id,
                'label', s.label,
                'value', s.value,
                'displayOrder', s.display_order,
                'isActive', s.is_active
              ) ORDER BY s.display_order ASC, s.created_at ASC)
              FROM product_specifications s
              WHERE s.product_id::text = p.id::text
            ),
            '[]'::jsonb
          ) AS specifications,
          COALESCE(
            (
              SELECT jsonb_agg(jsonb_build_object(
                'id', o.id,
                'title', o.title,
                'description', o.description,
                'discountType', o.discount_type,
                'discountValue', o.discount_value,
                'promoCode', o.promo_code,
                'minimumQuantity', o.minimum_quantity,
                'maximumQuantity', o.maximum_quantity,
                'eligibleProducts', o.eligible_products,
                'eligibleCategories', o.eligible_categories,
                'startDate', o.start_date,
                'endDate', o.end_date,
                'isActive', o.is_active,
                'displayOrder', o.display_order,
                'termsAndConditions', o.terms_and_conditions
              ) ORDER BY o.display_order ASC, o.created_at ASC)
              FROM product_offers o
              WHERE o.product_id::text = p.id::text
            ),
            '[]'::jsonb
          ) AS offers
        FROM products p
        ORDER BY p.updated_at DESC
      `;

      for (const p of rows) {
        const pId = String(p.id);
        const stockMap: Record<string, number> = {};
        let vars: any[] = [];
        if (Array.isArray(p.variants)) {
          vars = p.variants;
        } else if (typeof p.variants === "string") {
          try {
            vars = JSON.parse(p.variants);
          } catch {
            vars = [];
          }
        }
        for (const v of vars) {
          if (v && v.size) {
            stockMap[String(v.size)] = Number(v.stock_quantity || 0);
          }
        }
        sizeStockByProd.set(pId, stockMap);
      }
    } catch {
      try {
        rows = await sql`
          SELECT 
            id, name, slug, description, details_html, price, mrp, compare_at_price, is_tax_inclusive,
            images, sizes, colors, color_variants, tags, stock_quantity, is_active, category,
            department, subcategory, collection, fit, is_featured, is_best_seller, is_limited_edition, production_type,
            features, care_instructions, manufacturing_info, size_measurements,
            sku, front_showcase_image, back_showcase_image, front_showcase_title, front_showcase_subtitle, back_showcase_title, back_showcase_subtitle
          FROM products
          ORDER BY updated_at DESC
        `;
      } catch {
        rows = await sql`
          SELECT id, name, slug, description, price, images, sizes, colors, color_variants, tags, stock_quantity, is_active, category
          FROM products
          ORDER BY updated_at DESC
        `;
      }
      const productIds = rows.map((p: any) => String(p.id));
      let variants: any[] = [];
      if (productIds.length > 0) {
        try {
          variants = await sql`
            SELECT product_id, size, stock_quantity
            FROM product_variants
            WHERE product_id IN (${productIds})
          `;
        } catch {
          variants = [];
        }
      }
      for (const v of variants) {
        const pid = String(v.product_id);
        if (!sizeStockByProd.has(pid)) sizeStockByProd.set(pid, {});
        const sz = String(v.size || "");
        if (sz) {
          sizeStockByProd.get(pid)![sz] = Number(v.stock_quantity || 0);
        }
      }
    }

    const result: AdminProduct[] = rows.map((p: any) => {
      const rawImgs = Array.isArray(p.images)
        ? p.images
        : typeof p.images === "string"
          ? (() => {
              try {
                return JSON.parse(p.images);
              } catch {
                return [];
              }
            })()
          : [];
      const cleanImgs = rawImgs.map((img: any) => String(img || "").trim()).filter(Boolean);

      const rawHighlights = Array.isArray(p.highlights)
        ? p.highlights
        : typeof p.highlights === "string"
          ? (() => {
              try {
                return JSON.parse(p.highlights);
              } catch {
                return [];
              }
            })()
          : [];
      const highlights = rawHighlights.map((h: any) => ({
        id: String(h.id),
        productId: String(p.id),
        imageUrl: String(h.imageUrl || h.image_url || ""),
        title: h.title ?? null,
        description: h.description ?? null,
        displayOrder: Number(h.displayOrder ?? h.display_order ?? 0),
        isActive: h.isActive !== false && h.is_active !== false,
      }));

      const rawSpecs = Array.isArray(p.specifications)
        ? p.specifications
        : typeof p.specifications === "string"
          ? (() => {
              try {
                return JSON.parse(p.specifications);
              } catch {
                return [];
              }
            })()
          : [];
      const specifications = rawSpecs.map((s: any) => ({
        id: String(s.id),
        productId: String(p.id),
        label: String(s.label || ""),
        value: String(s.value || ""),
        displayOrder: Number(s.displayOrder ?? s.display_order ?? 0),
        isActive: s.isActive !== false && s.is_active !== false,
      }));

      const rawOffers = Array.isArray(p.offers)
        ? p.offers
        : typeof p.offers === "string"
          ? (() => {
              try {
                return JSON.parse(p.offers);
              } catch {
                return [];
              }
            })()
          : [];
      const offers = rawOffers.map((o: any) => ({
        id: String(o.id),
        title: String(o.title || ""),
        description: o.description ?? null,
        discountType: o.discountType || o.discount_type || "percentage",
        discountValue: Number(o.discountValue ?? o.discount_value ?? 0),
        promoCode: o.promoCode || o.promo_code || null,
        minimumQuantity: Number(o.minimumQuantity ?? o.minimum_quantity ?? 1),
        maximumQuantity: o.maximumQuantity !== undefined ? Number(o.maximumQuantity) : null,
        eligibleProducts: Array.isArray(o.eligibleProducts) ? o.eligibleProducts : [],
        eligibleCategories: Array.isArray(o.eligibleCategories) ? o.eligibleCategories : [],
        startDate: o.startDate || o.start_date || null,
        endDate: o.endDate || o.end_date || null,
        isActive: o.isActive !== false && o.is_active !== false,
        displayOrder: Number(o.displayOrder ?? o.display_order ?? 0),
        termsAndConditions: o.termsAndConditions || o.terms_and_conditions || null,
      }));

      const mrpVal =
        p.mrp != null
          ? String(p.mrp)
          : p.compare_at_price != null
            ? String(p.compare_at_price)
            : null;

      return {
        id: String(p.id),
        title: p.name,
        name: p.name,
        handle: p.slug,
        slug: p.slug,
        sku: p.sku || null,
        status:
          p.is_active === 0 || p.is_active === false || p.is_active === "false"
            ? "DRAFT"
            : "ACTIVE",
        totalInventory: Number(p.stock_quantity ?? 0),
        featuredImage: cleanImgs[0] || null,
        images: cleanImgs,
        price: String(p.price),
        mrp: mrpVal,
        isTaxInclusive: p.is_tax_inclusive !== false,
        description: p.description ?? null,
        detailsHtml: p.details_html ?? null,
        highlights,
        specifications,
        offers,
        features: Array.isArray(p.features) ? p.features : [],
        careInstructions: Array.isArray(p.care_instructions) ? p.care_instructions : [],
        manufacturingInfo: p.manufacturing_info || {},
        sizeMeasurements: Array.isArray(p.size_measurements) ? p.size_measurements : [],
        sizes: Array.isArray(p.sizes) ? p.sizes : [],
        colors: Array.isArray(p.colors) ? p.colors : [],
        colorVariants: (() => {
          const raw = Array.isArray(p.color_variants)
            ? p.color_variants
            : typeof p.color_variants === "string"
              ? JSON.parse(p.color_variants)
              : [];
          return raw.map((cv: any) => {
            const rawImgs =
              Array.isArray(cv.images) && cv.images.length > 0
                ? cv.images
                : cv.imageUrl
                  ? [cv.imageUrl]
                  : [];
            const cvImages: string[] = rawImgs
              .map((img: any) => String(img || "").trim())
              .filter(Boolean);
            return {
              id: cv.id || `cv_${Math.random().toString(36).slice(2, 6)}`,
              name: String(cv.name || "").trim(),
              hex: cv.hex || undefined,
              images: cvImages,
              imageUrl: cvImages[0] || "",
            };
          });
        })(),
        tags: Array.isArray(p.tags) ? p.tags : [],
        category: p.category ?? null,
        subcategory: p.subcategory ?? null,
        collection: p.collection ?? null,
        fit: p.fit ?? null,
        department: (p.department as "men" | "women" | "unisex") || "men",
        productionType: (p.production_type as "dtf" | "embroidery") || "dtf",
        production_type: (p.production_type as "dtf" | "embroidery") || "dtf",
        isFeatured: Boolean(p.is_featured),
        isBestSeller: Boolean(
          p.is_best_seller === 1 ||
            p.is_best_seller === true ||
            p.is_best_seller === "1" ||
            p.is_best_seller === "true",
        ),
        isLimitedEdition: Boolean(
          p.is_limited_edition === 1 ||
            p.is_limited_edition === true ||
            p.is_limited_edition === "1" ||
            p.is_limited_edition === "true",
        ),
        sizeStock: sizeStockByProd.get(String(p.id)) || {},
        frontShowcaseImage: p.front_showcase_image || null,
        backShowcaseImage: p.back_showcase_image || null,
        frontShowcaseTitle: p.front_showcase_title || null,
        frontShowcaseSubtitle: p.front_showcase_subtitle || null,
        backShowcaseTitle: p.back_showcase_title || null,
        backShowcaseSubtitle: p.back_showcase_subtitle || null,
      };
    });

    _adminProductsCache = { data: result, timestamp: Date.now() };
    return result;
  });

export const adminAddInventory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { productId: string; quantity: number; reason?: string }) => ({
    productId: String(d.productId),
    quantity: Math.max(1, Math.round(Number(d.quantity) || 1)),
    reason: d.reason ? String(d.reason).slice(0, 120) : "Admin manual add",
  }))
  .handler(async ({ data, context }) => {
    const res = await addInventory(context as any, {
      productId: data.productId,
      quantity: data.quantity,
      reason: data.reason,
    });
    invalidateCatalogCache();
    return res;
  });

export const adminRemoveInventory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { productId: string; quantity: number; reason?: string }) => ({
    productId: String(d.productId),
    quantity: Math.max(1, Math.round(Number(d.quantity) || 1)),
    reason: d.reason ? String(d.reason).slice(0, 120) : "Admin manual remove",
  }))
  .handler(async ({ data, context }) => {
    const res = await removeInventory(context as any, {
      productId: data.productId,
      quantity: data.quantity,
      reason: data.reason,
    });
    invalidateCatalogCache();
    return res;
  });

export const adminSetInventory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { productId: string; quantity: number; reason?: string }) => ({
    productId: String(d.productId),
    quantity: Math.max(0, Math.round(Number(d.quantity) || 0)),
    reason: d.reason ? String(d.reason).slice(0, 120) : "Admin manual set",
  }))
  .handler(async ({ data, context }) => {
    const res = await setInventory(context as any, {
      productId: data.productId,
      quantity: data.quantity,
      reason: data.reason,
    });
    invalidateCatalogCache();
    return res;
  });

function unwrapInput(d: any) {
  let target = d;
  while (target && typeof target === "object" && "data" in target) {
    target = target.data;
  }
  return target;
}

export async function persistBase64ImagesToMedia(
  images: string[],
  userEmail: string = "Admin",
): Promise<string[]> {
  if (!Array.isArray(images) || images.length === 0) return [];
  const sql = getSql();
  const result: string[] = [];

  for (const img of images) {
    const trimmed = String(img || "").trim();
    if (!trimmed) continue;

    // Check if it's a data URL
    if (trimmed.startsWith("data:image/")) {
      try {
        const mimeMatch = trimmed.match(/^data:([^;]+);base64,/);
        const mimeType = mimeMatch ? mimeMatch[1] : "image/jpeg";
        const cleanBase64 = trimmed.replace(/^data:[^;]+;base64,/, "");
        const actualSize = Math.round((cleanBase64.length * 3) / 4);
        const mediaId = `med_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
        const now = new Date().toISOString();

        await sql`
          INSERT INTO website_media (id, file_name, mime_type, media_type, size_bytes, data_base64, created_at, created_by)
          VALUES (${mediaId}, 'product-photo', ${mimeType}, 'image', ${actualSize}, ${cleanBase64}, ${now}, ${userEmail})
        `;
        result.push(`/api/media/${mediaId}`);
      } catch (err) {
        console.warn(
          "[persistBase64ImagesToMedia] Failed to persist data URL to website_media:",
          err,
        );
        result.push(trimmed);
      }
    } else {
      result.push(trimmed);
    }
  }
  return result;
}

export const adminUploadProductMedia = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => {
    const raw = unwrapInput(d);
    return {
      fileName: String(raw?.fileName || "product-image").slice(0, 150),
      mimeType: String(raw?.mimeType || "image/jpeg")
        .toLowerCase()
        .slice(0, 50),
      dataBase64: String(raw?.dataBase64 || ""),
    };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();

    if (!data.dataBase64) {
      throw new Error("Empty image content");
    }

    const cleanBase64 = data.dataBase64.replace(/^data:[^;]+;base64,/, "");
    const mediaId = `med_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const now = new Date().toISOString();
    const userEmail = (context as any)?.user?.email || "Admin";
    const actualSize = Math.round((cleanBase64.length * 3) / 4);

    await sql`
      INSERT INTO website_media (id, file_name, mime_type, media_type, size_bytes, data_base64, created_at, created_by)
      VALUES (${mediaId}, ${data.fileName}, ${data.mimeType}, 'image', ${actualSize}, ${cleanBase64}, ${now}, ${userEmail})
    `;

    return {
      ok: true,
      mediaId,
      mediaUrl: `/api/media/${mediaId}`,
    };
  });

export const adminDeleteProduct = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => {
    const raw = unwrapInput(d);
    const productId = raw?.productId ?? raw?.id ?? raw?.product_id ?? raw;
    return {
      productId: String(productId ?? "").trim(),
    };
  })
  .handler(async ({ data, context }): Promise<{ ok: true; archived: boolean }> => {
    await assertAdmin(context as any);
    const sql = getSql();
    if (!data.productId) {
      throw new Error("Missing product ID");
    }

    try {
      await sql`
        UPDATE order_items
        SET product_id = NULL, variant_id = NULL
        WHERE product_id::text = ${data.productId}
           OR variant_id::text IN (SELECT id::text FROM product_variants WHERE product_id::text = ${data.productId})
      `;
    } catch {
      await sql`UPDATE order_items SET product_id = NULL WHERE product_id::text = ${data.productId}`;
    }

    await sql`DELETE FROM product_variants WHERE product_id::text = ${data.productId}`;
    await sql`DELETE FROM product_images WHERE product_id::text = ${data.productId}`;
    try {
      await sql`DELETE FROM product_highlights WHERE product_id::text = ${data.productId}`;
      await sql`DELETE FROM product_specifications WHERE product_id::text = ${data.productId}`;
      await sql`DELETE FROM product_offers WHERE product_id::text = ${data.productId}`;
    } catch {
      /* non-fatal if table not yet present */
    }
    await sql`DELETE FROM favorites WHERE product_handle::text = ${data.productId} OR product_handle::text IN (SELECT slug FROM products WHERE id::text = ${data.productId})`;
    await sql`DELETE FROM reviews WHERE product_id::text = ${data.productId}`;
    await sql`DELETE FROM inventory_transactions WHERE product_id::text = ${data.productId}`;

    try {
      await sql`DELETE FROM products WHERE id::text = ${data.productId} OR slug::text = ${data.productId}`;
    } catch (delErr: any) {
      logServerSyncEvent("DATABASE_ERROR", {
        operation: "adminDeleteProduct",
        productId: data.productId,
        status: "FAILED",
        error: delErr?.message || String(delErr),
      });
      throw new Error(`Database deletion failed: ${delErr?.message || String(delErr)}`);
    }

    // 1. Permanently remove from fallback source file (src/lib/fallback-products.ts) on disk & memory
    const { removeProductFromFile } = await import("@/lib/fallback-products-manager.server");
    await removeProductFromFile(data.productId);

    // 2. Persist deletion in store_settings tombstones and update catalog timestamp
    try {
      const currentSettings =
        await sql`SELECT deleted_product_ids FROM store_settings WHERE id = 'default' LIMIT 1`;
      let deletedIds: string[] = [];
      if (currentSettings && currentSettings.length > 0) {
        const raw = currentSettings[0].deleted_product_ids;
        if (Array.isArray(raw)) deletedIds = raw;
        else if (typeof raw === "string") {
          try {
            deletedIds = JSON.parse(raw);
          } catch {
            deletedIds = [];
          }
        }
      }
      if (!deletedIds.includes(data.productId)) {
        deletedIds.push(data.productId);
      }
      await sql`
        UPDATE store_settings
        SET updated_at = NOW(),
            deleted_product_ids = ${JSON.stringify(deletedIds)}::jsonb
        WHERE id = 'default'
      `;
    } catch {
      /* non-fatal */
    }

    invalidateCatalogCache();

    try {
      // Clean up featured products reference in website configs
      const configs =
        await sql`SELECT id, config FROM website_published UNION ALL SELECT id, config FROM website_draft`;
      for (const row of configs ?? []) {
        if (row?.config && typeof row.config === "object") {
          const cfg = row.config;
          if (Array.isArray(cfg?.featuredProducts?.productIds)) {
            const before = cfg.featuredProducts.productIds.length;
            cfg.featuredProducts.productIds = cfg.featuredProducts.productIds.filter(
              (pId: string) => pId !== data.productId && !pId.includes(data.productId),
            );
            if (cfg.featuredProducts.productIds.length !== before) {
              if (row.id === "live") {
                await sql`UPDATE website_published SET config = ${JSON.stringify(cfg)}::jsonb WHERE id = 'live'`;
              } else if (row.id === "current") {
                await sql`UPDATE website_draft SET config = ${JSON.stringify(cfg)}::jsonb WHERE id = 'current'`;
              }
            }
          }
        }
      }
    } catch {
      // ignore non-fatal website config cleanup
    }

    await logAudit(context as any, "product.delete", "product", data.productId, {
      id: data.productId,
    });

    logServerSyncEvent("PRODUCT_DELETE", {
      operation: "adminDeleteProduct",
      productId: data.productId,
      status: "SUCCESS",
    });

    return { ok: true, archived: false };
  });

export const adminSetProductStatus = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => {
    const raw = unwrapInput(d);
    const productId = raw?.productId ?? raw?.id ?? raw?.product_id ?? "";
    const status = raw?.status === "ACTIVE" ? "ACTIVE" : "DRAFT";
    return {
      productId: String(productId ?? "").trim(),
      status: status as "ACTIVE" | "DRAFT",
    };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    const sql = getSql();

    try {
      const updated = await sql`
        UPDATE products SET is_active = ${data.status === "ACTIVE"}, updated_at = NOW()
        WHERE id::text = ${data.productId} OR slug::text = ${data.productId}
        RETURNING id, name, slug, is_active
      `;

      if (!updated || updated.length === 0) {
        throw new Error(`Product not found with ID ${data.productId}`);
      }

      try {
        await sql`UPDATE store_settings SET updated_at = NOW() WHERE id = 'default'`;
      } catch {
        /* non-fatal */
      }

      invalidateCatalogCache();

      logServerSyncEvent("PRODUCT_PUBLISH", {
        operation: data.status === "ACTIVE" ? "publishProduct" : "unpublishProduct",
        productId: data.productId,
        status: "SUCCESS",
        details: { status: data.status, updatedId: updated[0].id },
      });

      return { ok: true, product: updated[0] };
    } catch (err: any) {
      logServerSyncEvent("DATABASE_ERROR", {
        operation: "adminSetProductStatus",
        productId: data.productId,
        status: "FAILED",
        error: err?.message || String(err),
      });
      throw new Error(`Status update failed: ${err?.message || String(err)}`);
    }
  });

export const adminCreateProduct = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => unwrapInput(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const values = normalizeProductInput(data);
    const userEmail = (context as any)?.user?.email || "Admin";

    // Auto-persist any base64 images into website_media
    values.images = await persistBase64ImagesToMedia(values.images, userEmail);
    if (Array.isArray(values.color_variants)) {
      for (const cv of values.color_variants) {
        if (Array.isArray(cv.images) && cv.images.length > 0) {
          cv.images = await persistBase64ImagesToMedia(cv.images, userEmail);
          cv.imageUrl = cv.images[0] || cv.imageUrl || "";
        } else if (typeof cv.imageUrl === "string" && cv.imageUrl.startsWith("data:image/")) {
          const persisted = await persistBase64ImagesToMedia([cv.imageUrl], userEmail);
          cv.imageUrl = persisted[0] || cv.imageUrl;
          cv.images = [cv.imageUrl];
        }
      }
    }
    if (Array.isArray(values.highlights)) {
      for (const h of values.highlights) {
        if (typeof h.imageUrl === "string" && h.imageUrl.startsWith("data:image/")) {
          const persisted = await persistBase64ImagesToMedia([h.imageUrl], userEmail);
          h.imageUrl = persisted[0] || h.imageUrl;
        }
      }
    }

    if (typeof values.front_showcase_image === "string" && values.front_showcase_image.startsWith("data:image/")) {
      const persisted = await persistBase64ImagesToMedia([values.front_showcase_image], userEmail);
      values.front_showcase_image = persisted[0] || values.front_showcase_image;
    }
    if (typeof values.back_showcase_image === "string" && values.back_showcase_image.startsWith("data:image/")) {
      const persisted = await persistBase64ImagesToMedia([values.back_showcase_image], userEmail);
      values.back_showcase_image = persisted[0] || values.back_showcase_image;
    }

    const sql = getSql();
    const productId = `prod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const base = slugify(values.name) || "product";
    const slug = values.slug || `${base}-${Math.random().toString(36).slice(2, 6)}`;

    const doInsert = async () => {
      try {
        await sql`
          INSERT INTO products (
            id, name, slug, sku, description, details_html, price, base_price, mrp, compare_at_price, is_tax_inclusive, currency, images, category, subcategory, collection, fit, department, production_type, is_featured, is_best_seller, is_limited_edition, sizes, colors, color_variants, stock_quantity, is_active, tags, features, care_instructions, manufacturing_info, size_measurements,
            front_showcase_image, back_showcase_image, front_showcase_title, front_showcase_subtitle, back_showcase_title, back_showcase_subtitle
          ) VALUES (
            ${productId}, ${values.name}, ${slug}, ${values.sku || null}, ${values.description}, ${values.details_html}, ${values.price}, ${values.price}, ${values.mrp}, ${values.compare_at_price}, ${values.is_tax_inclusive}, 'INR',
            ${JSON.stringify(values.images)}::jsonb, ${values.category}, ${values.subcategory}, ${values.collection}, ${values.fit || null}, ${values.department}, ${values.production_type || 'dtf'}, ${values.is_featured}, ${values.is_best_seller}, ${values.is_limited_edition}, ${JSON.stringify(values.sizes)}::jsonb,
            ${JSON.stringify(values.colors)}::jsonb, ${JSON.stringify(values.color_variants || [])}::jsonb, ${values.stock_quantity}, ${values.is_active}, ${JSON.stringify(values.tags)}::jsonb,
            ${JSON.stringify(values.features)}::jsonb, ${JSON.stringify(values.care_instructions)}::jsonb,
            ${JSON.stringify(values.manufacturing_info)}::jsonb, ${JSON.stringify(values.size_measurements)}::jsonb,
            ${values.front_showcase_image || null}, ${values.back_showcase_image || null}, ${values.front_showcase_title || null}, ${values.front_showcase_subtitle || null}, ${values.back_showcase_title || null}, ${values.back_showcase_subtitle || null}
          );
        `;
      } catch (colErr: any) {
        const msg = String(colErr?.message || "").toLowerCase();
        if (
          msg.includes("details_html") ||
          msg.includes("base_price") ||
          msg.includes("mrp") ||
          msg.includes("features")
        ) {
          await sql`
            INSERT INTO products (
              id, name, slug, description, price, currency, images, category, subcategory, collection, department, production_type, is_featured, sizes, colors, color_variants, stock_quantity, is_active, tags
            ) VALUES (
              ${productId}, ${values.name}, ${slug}, ${values.description}, ${values.price}, 'INR',
              ${JSON.stringify(values.images)}::jsonb, ${values.category}, ${values.subcategory}, ${values.collection}, ${values.department}, ${values.production_type || 'dtf'}, ${values.is_featured}, ${JSON.stringify(values.sizes)}::jsonb,
              ${JSON.stringify(values.colors)}::jsonb, ${JSON.stringify(values.color_variants || [])}::jsonb, ${values.stock_quantity}, ${values.is_active}, ${JSON.stringify(values.tags)}::jsonb
            );
          `;
        } else {
          throw colErr;
        }
      }
    };

    try {
      await doInsert();
    } catch (insertErr: any) {
      // Auto-heal schema if id, base_price, or other constraints conflict
      try {
        await sql`
          DO $$
          DECLARE r RECORD;
          BEGIN
            FOR r IN (
              SELECT tc.table_schema, tc.table_name, tc.constraint_name
              FROM information_schema.table_constraints tc
              WHERE tc.constraint_type = 'FOREIGN KEY'
                AND tc.table_schema = 'public'
                AND (
                  tc.table_name IN ('order_items', 'cart', 'carts', 'cart_items', 'product_variants', 'product_images', 'reviews', 'favorites', 'inventory_transactions', 'orders')
                  OR tc.constraint_name LIKE '%product%'
                  OR tc.constraint_name LIKE '%variant%'
                )
            ) LOOP
              EXECUTE 'ALTER TABLE ' || quote_ident(r.table_schema) || '.' || quote_ident(r.table_name) || ' DROP CONSTRAINT IF EXISTS ' || quote_ident(r.constraint_name) || ' CASCADE';
            END LOOP;
          END $$;
        `;
        await sql`ALTER TABLE products ALTER COLUMN id TYPE TEXT USING id::text`;
        await sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS base_price NUMERIC DEFAULT 0`;
        await sql`ALTER TABLE products ALTER COLUMN base_price DROP NOT NULL`;
        await sql`ALTER TABLE products ALTER COLUMN base_price SET DEFAULT 0`;
        await sql`ALTER TABLE products ALTER COLUMN price DROP NOT NULL`;
        await sql`ALTER TABLE product_variants ALTER COLUMN product_id TYPE TEXT USING product_id::text`;
        await sql`ALTER TABLE product_variants ALTER COLUMN id TYPE TEXT USING id::text`;
        await doInsert();
      } catch {
        throw insertErr;
      }
    }

    await syncProductVariants(
      context as any,
      productId,
      values.sizes,
      values.colors,
      values.stock_quantity,
      values.sizeStock,
      values.color_variants,
      values.images[0] || null,
    );

    // Save highlights if provided
    if (Array.isArray(values.highlights) && values.highlights.length > 0) {
      for (const h of values.highlights) {
        try {
          await sql`
            INSERT INTO product_highlights (
              id, product_id, image_url, title, description, display_order, is_active
            ) VALUES (
              ${h.id}, ${productId}, ${h.imageUrl}, ${h.title}, ${h.description}, ${h.displayOrder}, ${h.isActive}
            )
          `;
        } catch (hErr) {
          console.warn("[adminCreateProduct] highlight insert warning:", hErr);
        }
      }
    }

    // Save specifications if provided
    if (Array.isArray(values.specifications) && values.specifications.length > 0) {
      for (const s of values.specifications) {
        try {
          await sql`
            INSERT INTO product_specifications (
              id, product_id, label, value, display_order, is_active
            ) VALUES (
              ${s.id}, ${productId}, ${s.label}, ${s.value}, ${s.displayOrder}, ${s.isActive}
            )
          `;
        } catch (sErr) {
          console.warn("[adminCreateProduct] spec insert warning:", sErr);
        }
      }
    }

    // Save offers if provided
    if (Array.isArray(values.offers) && values.offers.length > 0) {
      for (const o of values.offers) {
        try {
          const offId =
            o.id && !o.id.startsWith("offer-") && !o.id.startsWith("temp-")
              ? o.id
              : `off_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          const isActive = o.isActive !== false ? 1 : 0;
          const eligProds = JSON.stringify(
            Array.isArray(o.eligibleProducts) ? o.eligibleProducts : [],
          );
          const eligCats = JSON.stringify(
            Array.isArray(o.eligibleCategories) ? o.eligibleCategories : [],
          );
          await sql`
            INSERT INTO product_offers (
              id, product_id, title, description, discount_type, discount_value, promo_code, minimum_quantity, maximum_quantity, eligible_products, eligible_categories, start_date, end_date, is_active, display_order, terms_and_conditions
            ) VALUES (
              ${offId}, ${productId}, ${o.title}, ${o.description || null}, ${o.discountType || "percentage"}, ${Number(o.discountValue || 0)}, ${o.promoCode ? o.promoCode.toUpperCase() : null}, ${Number(o.minimumQuantity || 1)}, ${o.maximumQuantity ? Number(o.maximumQuantity) : null}, ${eligProds}, ${eligCats}, ${o.startDate || null}, ${o.endDate || null}, ${isActive}, ${Number(o.displayOrder || 0)}, ${o.termsAndConditions || null}
            )
          `;
        } catch (oErr) {
          console.warn("[adminCreateProduct] offer insert warning:", oErr);
        }
      }
    }

    try {
      const sql = getSql();
      await sql`UPDATE store_settings SET updated_at = NOW() WHERE id = 'default'`;
    } catch {
      /* non-fatal */
    }

    await logAudit(context as any, "product.create", "product", productId, {
      name: values.name,
      stock: values.stock_quantity,
    });
    invalidateCatalogCache();

    logServerSyncEvent("PRODUCT_CREATE", {
      operation: "adminCreateProduct",
      productId,
      status: "SUCCESS",
      details: { name: values.name, stock: values.stock_quantity, price: values.price },
    });

    return { ok: true, productId };
  });

export const adminUpdateProduct = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => unwrapInput(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    const productId = String(data?.productId || data?.id || data?.product_id || "").trim();
    if (!productId) throw new Error("Invalid product data: missing product id");
    data.productId = productId;
    const values = normalizeProductInput(data);
    const userEmail = (context as any)?.user?.email || "Admin";

    // Auto-persist any base64 images into website_media
    values.images = await persistBase64ImagesToMedia(values.images, userEmail);
    if (Array.isArray(values.color_variants)) {
      for (const cv of values.color_variants) {
        if (Array.isArray(cv.images) && cv.images.length > 0) {
          cv.images = await persistBase64ImagesToMedia(cv.images, userEmail);
          cv.imageUrl = cv.images[0] || cv.imageUrl || "";
        } else if (typeof cv.imageUrl === "string" && cv.imageUrl.startsWith("data:image/")) {
          const persisted = await persistBase64ImagesToMedia([cv.imageUrl], userEmail);
          cv.imageUrl = persisted[0] || cv.imageUrl;
          cv.images = [cv.imageUrl];
        }
      }
    }
    if (Array.isArray(values.highlights)) {
      for (const h of values.highlights) {
        if (typeof h.imageUrl === "string" && h.imageUrl.startsWith("data:image/")) {
          const persisted = await persistBase64ImagesToMedia([h.imageUrl], userEmail);
          h.imageUrl = persisted[0] || h.imageUrl;
        }
      }
    }

    if (typeof values.front_showcase_image === "string" && values.front_showcase_image.startsWith("data:image/")) {
      const persisted = await persistBase64ImagesToMedia([values.front_showcase_image], userEmail);
      values.front_showcase_image = persisted[0] || values.front_showcase_image;
    }
    if (typeof values.back_showcase_image === "string" && values.back_showcase_image.startsWith("data:image/")) {
      const persisted = await persistBase64ImagesToMedia([values.back_showcase_image], userEmail);
      values.back_showcase_image = persisted[0] || values.back_showcase_image;
    }

    const sql = getSql();

    let updatedRows: any[] = [];
    try {
      updatedRows = await sql`
        UPDATE products SET
          name = ${values.name},
          sku = ${values.sku || null},
          slug = COALESCE(${values.slug || null}, slug),
          description = ${values.description},
          details_html = ${values.details_html},
          price = ${values.price},
          base_price = ${values.price},
          mrp = ${values.mrp},
          compare_at_price = ${values.compare_at_price},
          is_tax_inclusive = ${values.is_tax_inclusive},
          images = ${JSON.stringify(values.images)}::jsonb,
          category = ${values.category},
          subcategory = ${values.subcategory},
          collection = ${values.collection},
          fit = ${values.fit || null},
          department = ${values.department},
          production_type = ${values.production_type || 'dtf'},
          is_featured = ${values.is_featured},
          is_best_seller = ${values.is_best_seller},
          is_limited_edition = ${values.is_limited_edition},
          sizes = ${JSON.stringify(values.sizes)}::jsonb,
          colors = ${JSON.stringify(values.colors)}::jsonb,
          color_variants = ${JSON.stringify(values.color_variants || [])}::jsonb,
          stock_quantity = ${values.stock_quantity},
          is_active = ${values.is_active},
          tags = ${JSON.stringify(values.tags)}::jsonb,
          features = ${JSON.stringify(values.features)}::jsonb,
          care_instructions = ${JSON.stringify(values.care_instructions)}::jsonb,
          manufacturing_info = ${JSON.stringify(values.manufacturing_info)}::jsonb,
          size_measurements = ${JSON.stringify(values.size_measurements)}::jsonb,
          front_showcase_image = ${values.front_showcase_image || null},
          back_showcase_image = ${values.back_showcase_image || null},
          front_showcase_title = ${values.front_showcase_title || null},
          front_showcase_subtitle = ${values.front_showcase_subtitle || null},
          back_showcase_title = ${values.back_showcase_title || null},
          back_showcase_subtitle = ${values.back_showcase_subtitle || null},
          updated_at = NOW()
        WHERE id::text = ${data.productId} OR slug::text = ${data.productId}
        RETURNING id, name, slug, price, stock_quantity, is_active
      `;
    } catch (updateErr: any) {
      const msg = String(updateErr?.message || "").toLowerCase();
      try {
        updatedRows = await sql`
          UPDATE products SET
            name = ${values.name},
            description = ${values.description},
            price = ${values.price},
            images = ${JSON.stringify(values.images)}::jsonb,
            category = ${values.category},
          subcategory = ${values.subcategory},
          collection = ${values.collection},
          fit = ${values.fit || null},
          department = ${values.department},
          production_type = ${values.production_type || 'dtf'},
          is_featured = ${values.is_featured},
          is_best_seller = ${values.is_best_seller},
          is_limited_edition = ${values.is_limited_edition},
            sizes = ${JSON.stringify(values.sizes)}::jsonb,
            colors = ${JSON.stringify(values.colors)}::jsonb,
            color_variants = ${JSON.stringify(values.color_variants || [])}::jsonb,
            stock_quantity = ${values.stock_quantity},
            is_active = ${values.is_active},
            tags = ${JSON.stringify(values.tags)}::jsonb,
            updated_at = NOW()
          WHERE id::text = ${data.productId} OR slug::text = ${data.productId}
          RETURNING id, name, slug, price, stock_quantity, is_active
        `;
      } catch (fallbackErr: any) {
        logServerSyncEvent("DATABASE_ERROR", {
          operation: "adminUpdateProduct",
          productId: data.productId,
          status: "FAILED",
          error: updateErr?.message || String(updateErr),
        });
        throw new Error(`Product update failed: ${updateErr?.message || String(updateErr)}`);
      }
    }

    if (!updatedRows || updatedRows.length === 0) {
      logServerSyncEvent("DATABASE_ERROR", {
        operation: "adminUpdateProduct",
        productId: data.productId,
        status: "FAILED",
        error: "No product matched the specified ID or slug",
      });
      throw new Error(`Product update failed: No product found with ID "${data.productId}".`);
    }

    const canonicalId = String(updatedRows[0].id);

    await syncProductVariants(
      context as any,
      canonicalId,
      values.sizes,
      values.colors,
      values.stock_quantity,
      values.sizeStock,
      values.color_variants,
      values.images[0] || null,
    );

    // Sync highlights
    if (Array.isArray(values.highlights)) {
      try {
        await sql`DELETE FROM product_highlights WHERE product_id::text = ${canonicalId}`;
        for (const h of values.highlights) {
          await sql`
            INSERT INTO product_highlights (
              id, product_id, image_url, title, description, display_order, is_active
            ) VALUES (
              ${h.id}, ${canonicalId}, ${h.imageUrl}, ${h.title}, ${h.description}, ${h.displayOrder}, ${h.isActive}
            )
          `;
        }
      } catch (hErr) {
        console.warn("[adminUpdateProduct] highlight sync warning:", hErr);
      }
    }

    // Sync specifications
    if (Array.isArray(values.specifications)) {
      try {
        await sql`DELETE FROM product_specifications WHERE product_id::text = ${canonicalId}`;
        for (const s of values.specifications) {
          await sql`
            INSERT INTO product_specifications (
              id, product_id, label, value, display_order, is_active
            ) VALUES (
              ${s.id}, ${canonicalId}, ${s.label}, ${s.value}, ${s.displayOrder}, ${s.isActive}
            )
          `;
        }
      } catch (sErr) {
        console.warn("[adminUpdateProduct] spec sync warning:", sErr);
      }
    }

    // Sync offers
    if (Array.isArray(values.offers)) {
      try {
        await sql`DELETE FROM product_offers WHERE product_id::text = ${canonicalId}`;
        for (const o of values.offers) {
          const offId =
            o.id && !o.id.startsWith("offer-") && !o.id.startsWith("temp-")
              ? o.id
              : `off_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          const isActive = o.isActive !== false ? 1 : 0;
          const eligProds = JSON.stringify(
            Array.isArray(o.eligibleProducts) ? o.eligibleProducts : [],
          );
          const eligCats = JSON.stringify(
            Array.isArray(o.eligibleCategories) ? o.eligibleCategories : [],
          );
          await sql`
            INSERT INTO product_offers (
              id, product_id, title, description, discount_type, discount_value, promo_code, minimum_quantity, maximum_quantity, eligible_products, eligible_categories, start_date, end_date, is_active, display_order, terms_and_conditions
            ) VALUES (
              ${offId}, ${canonicalId}, ${o.title}, ${o.description || null}, ${o.discountType || "percentage"}, ${Number(o.discountValue || 0)}, ${o.promoCode ? o.promoCode.toUpperCase() : null}, ${Number(o.minimumQuantity || 1)}, ${o.maximumQuantity ? Number(o.maximumQuantity) : null}, ${eligProds}, ${eligCats}, ${o.startDate || null}, ${o.endDate || null}, ${isActive}, ${Number(o.displayOrder || 0)}, ${o.termsAndConditions || null}
            )
          `;
        }
      } catch (oErr) {
        console.warn("[adminUpdateProduct] offer sync warning:", oErr);
      }
    }

    try {
      await sql`UPDATE store_settings SET updated_at = NOW() WHERE id = 'default'`;
    } catch {
      /* non-fatal */
    }

    await logAudit(context as any, "product.update", "product", canonicalId, {
      name: values.name,
      stock: values.stock_quantity,
    });
    invalidateCatalogCache();

    logServerSyncEvent("PRODUCT_UPDATE", {
      operation: "adminUpdateProduct",
      productId: canonicalId,
      status: "SUCCESS",
      details: {
        name: values.name,
        price: values.price,
        stock: values.stock_quantity,
        is_active: values.is_active,
      },
    });

    return { ok: true, product: updatedRows[0] };
  });

export const adminBulkUpdateDepartment = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => {
    const raw = unwrapInput(d);
    const validDepts = ["men", "women", "unisex"] as const;
    const dept = String(raw?.department || "").toLowerCase().trim();
    if (!validDepts.includes(dept as any)) {
      throw new Error("Invalid department. Must be 'men', 'women', or 'unisex'.");
    }
    const rawIds = Array.isArray(raw?.productIds) ? raw.productIds : [];
    // Sanitize, filter empty/null, and deduplicate product IDs
    const productIds: string[] = Array.from(
      new Set(
        rawIds
          .map((id: any) => (id !== null && id !== undefined ? String(id).trim() : ""))
          .filter((id: string): id is string => id.length > 0),
      ),
    );
    if (productIds.length === 0) {
      throw new Error("No products selected for department transfer.");
    }
    return {
      department: dept as "men" | "women" | "unisex",
      productIds,
    };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "products", "edit");
    await ensureDbSchema();
    const sql = getSql();

    const CHUNK_SIZE = 50;
    const allUpdatedRows: any[] = [];

    try {
      // Chunk execution into batches of 50 to guarantee never hitting parameter limits
      for (let i = 0; i < data.productIds.length; i += CHUNK_SIZE) {
        const chunk = data.productIds.slice(i, i + CHUNK_SIZE);
        const rows = await sql`
          UPDATE products 
          SET department = ${data.department}, updated_at = NOW() 
          WHERE id IN (${chunk})
          RETURNING id, name, department
        `;
        if (Array.isArray(rows)) {
          allUpdatedRows.push(...rows);
        }
      }

      // Safe verification if RETURNING returns empty on non-standard engines
      if (allUpdatedRows.length === 0) {
        for (let i = 0; i < data.productIds.length; i += CHUNK_SIZE) {
          const chunk = data.productIds.slice(i, i + CHUNK_SIZE);
          const verified = await sql`
            SELECT id, name, department FROM products 
            WHERE id IN (${chunk}) AND department = ${data.department}
          `;
          if (Array.isArray(verified)) {
            allUpdatedRows.push(...verified);
          }
        }
      }

      const updatedIdSet = new Set<string>(allUpdatedRows.map((r: any) => String(r.id)));
      const failedIds: string[] = data.productIds.filter((id: string) => !updatedIdSet.has(id));

      if (allUpdatedRows.length === 0) {
        throw new Error(
          `No products were updated. None of the ${data.productIds.length} selected product IDs were found in the database.`,
        );
      }

      try {
        await sql`UPDATE store_settings SET updated_at = NOW() WHERE id = 'default'`;
      } catch {
        /* non-fatal */
      }

      invalidateCatalogCache();

      await logAudit(context as any, "product.bulk_department_transfer", "products", data.department, {
        count: allUpdatedRows.length,
        totalRequested: data.productIds.length,
        productIds: data.productIds,
        updatedIds: Array.from(updatedIdSet),
        failedIds,
        department: data.department,
      });

      logServerSyncEvent("ADMIN_MUTATION", {
        operation: "adminBulkUpdateDepartment",
        status: "SUCCESS",
        details: {
          department: data.department,
          count: allUpdatedRows.length,
          failedCount: failedIds.length,
        },
      });

      return {
        ok: true,
        count: allUpdatedRows.length,
        totalRequested: data.productIds.length,
        failedCount: failedIds.length,
        failedIds,
        department: data.department,
      };
    } catch (err: any) {
      logServerSyncEvent("DATABASE_ERROR", {
        operation: "adminBulkUpdateDepartment",
        status: "FAILED",
        details: {
          department: data.department,
          productIds: data.productIds,
        },
        error: err?.message || String(err),
      });
      throw new Error(`Bulk department transfer failed: ${err?.message || String(err)}`);
    }
  });

export type AdminCategory = {
  id: string;
  name: string;
  slug: string;
  department: "men" | "women" | "unisex";
  description: string | null;
  imageUrl: string | null;
  isActive: boolean;
  displayOrder: number;
  productCount: number;
};

export const adminListCategories = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<AdminCategory[]> => {
    await assertAdmin(context as any, "products", "view");
    const sql = getSql();
    try {
      const rows = await sql`
        SELECT 
          c.id, c.name, c.slug, c.department, c.description, c.image_url, c.is_active, c.display_order,
          (
            SELECT count(*) 
            FROM products p 
            WHERE LOWER(p.category) = LOWER(c.name) OR LOWER(p.category) = LOWER(c.slug)
          ) AS product_count
        FROM categories c
        ORDER BY c.department ASC, c.display_order ASC, c.name ASC
      `;
      return (rows || []).map((r: any) => ({
        id: String(r.id),
        name: String(r.name),
        slug: String(r.slug),
        department: (r.department as any) || "unisex",
        description: r.description ? String(r.description) : null,
        imageUrl: r.image_url ? String(r.image_url) : null,
        isActive: r.is_active !== 0 && r.is_active !== false,
        displayOrder: Number(r.display_order || 0),
        productCount: Number(r.product_count || 0),
      }));
    } catch (err: any) {
      console.warn("adminListCategories error:", err);
      return [];
    }
  });

export const adminCreateCategory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => {
    const raw = unwrapInput(d);
    const name = String(raw?.name || "").trim();
    if (!name) throw new Error("Category name is required");
    const validDepts = ["men", "women", "unisex"];
    const dept = String(raw?.department || "unisex").toLowerCase().trim();
    return {
      name,
      slug: slugify(String(raw?.slug || name)) || slugify(name),
      department: (validDepts.includes(dept) ? dept : "unisex") as "men" | "women" | "unisex",
      description: raw?.description ? String(raw.description).trim() : null,
      imageUrl: raw?.imageUrl ? String(raw.imageUrl).trim() : null,
      displayOrder: Math.max(0, Number(raw?.displayOrder) || 0),
      isActive: raw?.isActive !== false,
    };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "products", "create");
    const sql = getSql();
    const id = `cat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const userEmail = (context as any)?.user?.email || "Admin";

    let finalImageUrl = data.imageUrl;
    if (finalImageUrl && finalImageUrl.startsWith("data:image/")) {
      const persisted = await persistBase64ImagesToMedia([finalImageUrl], userEmail);
      finalImageUrl = persisted[0] || finalImageUrl;
    }

    await sql`
      INSERT INTO categories (id, name, slug, department, description, image_url, display_order, is_active, created_at, updated_at)
      VALUES (
        ${id}, ${data.name}, ${data.slug}, ${data.department}, ${data.description},
        ${finalImageUrl}, ${data.displayOrder}, ${data.isActive ? 1 : 0}, NOW(), NOW()
      )
    `;

    invalidateCatalogCache();
    await logAudit(context as any, "category.create", "category", id, { name: data.name, department: data.department });
    return { ok: true, id };
  });

export const adminUpdateCategory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => {
    const raw = unwrapInput(d);
    const id = String(raw?.id || "").trim();
    if (!id) throw new Error("Category ID is required");
    const name = String(raw?.name || "").trim();
    if (!name) throw new Error("Category name is required");
    const validDepts = ["men", "women", "unisex"];
    const dept = String(raw?.department || "unisex").toLowerCase().trim();
    return {
      id,
      name,
      slug: slugify(String(raw?.slug || name)) || slugify(name),
      department: (validDepts.includes(dept) ? dept : "unisex") as "men" | "women" | "unisex",
      description: raw?.description ? String(raw.description).trim() : null,
      imageUrl: raw?.imageUrl ? String(raw.imageUrl).trim() : null,
      displayOrder: Math.max(0, Number(raw?.displayOrder) || 0),
      isActive: raw?.isActive !== false,
    };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "products", "edit");
    const sql = getSql();
    const userEmail = (context as any)?.user?.email || "Admin";

    let finalImageUrl = data.imageUrl;
    if (finalImageUrl && finalImageUrl.startsWith("data:image/")) {
      const persisted = await persistBase64ImagesToMedia([finalImageUrl], userEmail);
      finalImageUrl = persisted[0] || finalImageUrl;
    }

    await sql`
      UPDATE categories
      SET 
        name = ${data.name},
        slug = ${data.slug},
        department = ${data.department},
        description = ${data.description},
        image_url = ${finalImageUrl},
        display_order = ${data.displayOrder},
        is_active = ${data.isActive ? 1 : 0},
        updated_at = NOW()
      WHERE id = ${data.id}
    `;

    invalidateCatalogCache();
    await logAudit(context as any, "category.update", "category", data.id, { name: data.name, department: data.department });
    invalidateAdminDashboardCache();
    return { ok: true };
  });

export const adminDeleteCategory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => {
    const raw = unwrapInput(d);
    const id = String(raw?.id || "").trim();
    if (!id) throw new Error("Category ID is required");
    return { id };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "products", "delete");
    const sql = getSql();

    // Check if category is used by products
    const cats = await sql`SELECT name, slug FROM categories WHERE id = ${data.id} LIMIT 1`;
    if (cats.length > 0) {
      const cat = cats[0];
      const used = await sql`
        SELECT count(*) as count 
        FROM products 
        WHERE LOWER(category) = LOWER(${cat.name}) OR LOWER(category) = LOWER(${cat.slug})
      `;
      const count = Number(used[0]?.count || 0);
      if (count > 0) {
        throw new Error(`Cannot delete category "${cat.name}" because it is currently assigned to ${count} product(s). Please reassign or update those products first.`);
      }
    }

    await sql`DELETE FROM categories WHERE id = ${data.id}`;
    invalidateCatalogCache();
    await logAudit(context as any, "category.delete", "category", data.id, {});
    invalidateAdminDashboardCache();
    return { ok: true };
  });

export type AdminCollection = {
  id: string;
  name: string;
  slug: string;
  department: "men" | "women" | "unisex";
  description: string | null;
  imageUrl: string | null;
  bannerUrl: string | null;
  isActive: boolean;
  displayOrder: number;
  productCount: number;
};

export const adminListCollections = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<AdminCollection[]> => {
    await assertAdmin(context as any, "products", "view");
    const sql = getSql();
    try {
      const rows = await sql`
        SELECT 
          c.id, c.name, c.slug, c.department, c.description, c.image_url, c.banner_url, c.is_active, c.display_order,
          (
            SELECT count(*) 
            FROM products p 
            WHERE LOWER(p.collection) = LOWER(c.name) OR LOWER(p.collection) = LOWER(c.slug)
          ) AS product_count
        FROM collections c
        ORDER BY c.department ASC, c.display_order ASC, c.name ASC
      `;
      return (rows || []).map((r: any) => ({
        id: String(r.id),
        name: String(r.name),
        slug: String(r.slug),
        department: (r.department as any) || "unisex",
        description: r.description ? String(r.description) : null,
        imageUrl: r.image_url ? String(r.image_url) : null,
        bannerUrl: r.banner_url ? String(r.banner_url) : null,
        isActive: r.is_active !== 0 && r.is_active !== false,
        displayOrder: Number(r.display_order || 0),
        productCount: Number(r.product_count || 0),
      }));
    } catch {
      return [];
    }
  });

export const adminCreateCollection = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => {
    const raw = unwrapInput(d);
    const name = String(raw?.name || "").trim();
    if (!name) throw new Error("Collection name is required");
    const validDepts = ["men", "women", "unisex"];
    const dept = String(raw?.department || "unisex").toLowerCase().trim();
    return {
      name,
      slug: slugify(String(raw?.slug || name)) || slugify(name),
      department: (validDepts.includes(dept) ? dept : "unisex") as "men" | "women" | "unisex",
      description: raw?.description ? String(raw.description).trim() : null,
      imageUrl: raw?.imageUrl ? String(raw.imageUrl).trim() : null,
      bannerUrl: raw?.bannerUrl ? String(raw.bannerUrl).trim() : null,
      displayOrder: Math.max(0, Number(raw?.displayOrder) || 0),
      isActive: raw?.isActive !== false,
    };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "products", "create");
    const sql = getSql();
    const id = `col_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const userEmail = (context as any)?.user?.email || "Admin";

    let finalImageUrl = data.imageUrl;
    if (finalImageUrl && finalImageUrl.startsWith("data:image/")) {
      const persisted = await persistBase64ImagesToMedia([finalImageUrl], userEmail);
      finalImageUrl = persisted[0] || finalImageUrl;
    }
    let finalBannerUrl = data.bannerUrl;
    if (finalBannerUrl && finalBannerUrl.startsWith("data:image/")) {
      const persisted = await persistBase64ImagesToMedia([finalBannerUrl], userEmail);
      finalBannerUrl = persisted[0] || finalBannerUrl;
    }

    await sql`
      INSERT INTO collections (id, name, slug, department, description, image_url, banner_url, display_order, is_active, created_at, updated_at)
      VALUES (
        ${id}, ${data.name}, ${data.slug}, ${data.department}, ${data.description},
        ${finalImageUrl}, ${finalBannerUrl}, ${data.displayOrder}, ${data.isActive ? 1 : 0}, NOW(), NOW()
      )
    `;

    invalidateCatalogCache();
    await logAudit(context as any, "collection.create", "collection", id, { name: data.name, department: data.department });
    return { ok: true, id };
  });

export const adminUpdateCollection = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => {
    const raw = unwrapInput(d);
    const id = String(raw?.id || "").trim();
    if (!id) throw new Error("Collection ID is required");
    const name = String(raw?.name || "").trim();
    if (!name) throw new Error("Collection name is required");
    const validDepts = ["men", "women", "unisex"];
    const dept = String(raw?.department || "unisex").toLowerCase().trim();
    return {
      id,
      name,
      slug: slugify(String(raw?.slug || name)) || slugify(name),
      department: (validDepts.includes(dept) ? dept : "unisex") as "men" | "women" | "unisex",
      description: raw?.description ? String(raw.description).trim() : null,
      imageUrl: raw?.imageUrl ? String(raw.imageUrl).trim() : null,
      bannerUrl: raw?.bannerUrl ? String(raw.bannerUrl).trim() : null,
      displayOrder: Math.max(0, Number(raw?.displayOrder) || 0),
      isActive: raw?.isActive !== false,
    };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "products", "edit");
    const sql = getSql();
    const userEmail = (context as any)?.user?.email || "Admin";

    let finalImageUrl = data.imageUrl;
    if (finalImageUrl && finalImageUrl.startsWith("data:image/")) {
      const persisted = await persistBase64ImagesToMedia([finalImageUrl], userEmail);
      finalImageUrl = persisted[0] || finalImageUrl;
    }
    let finalBannerUrl = data.bannerUrl;
    if (finalBannerUrl && finalBannerUrl.startsWith("data:image/")) {
      const persisted = await persistBase64ImagesToMedia([finalBannerUrl], userEmail);
      finalBannerUrl = persisted[0] || finalBannerUrl;
    }

    await sql`
      UPDATE collections
      SET 
        name = ${data.name},
        slug = ${data.slug},
        department = ${data.department},
        description = ${data.description},
        image_url = ${finalImageUrl},
        banner_url = ${finalBannerUrl},
        display_order = ${data.displayOrder},
        is_active = ${data.isActive ? 1 : 0},
        updated_at = NOW()
      WHERE id = ${data.id}
    `;

    invalidateCatalogCache();
    await logAudit(context as any, "collection.update", "collection", data.id, { name: data.name, department: data.department });
    invalidateAdminDashboardCache();
    return { ok: true };
  });

export const adminDeleteCollection = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => {
    const raw = unwrapInput(d);
    const id = String(raw?.id || "").trim();
    if (!id) throw new Error("Collection ID is required");
    return { id };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "products", "delete");
    const sql = getSql();
    await sql`DELETE FROM collections WHERE id = ${data.id}`;
    invalidateCatalogCache();
    await logAudit(context as any, "collection.delete", "collection", data.id, {});
    invalidateAdminDashboardCache();
    return { ok: true };
  });

export const adminGetProductDetails = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { productId: string }) => ({ productId: String(d.productId) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();

    let highlights: any[] = [];
    let specifications: any[] = [];

    let offers: any[] = [];

    try {
      highlights = await sql`
        SELECT id, product_id, image_url, title, description, display_order, is_active
        FROM product_highlights
        WHERE product_id::text = ${data.productId}
        ORDER BY display_order ASC, created_at ASC
      `;
    } catch (err) {
      console.warn("[adminGetProductDetails] highlights query warning:", err);
    }

    try {
      specifications = await sql`
        SELECT id, product_id, label, value, display_order, is_active
        FROM product_specifications
        WHERE product_id::text = ${data.productId}
        ORDER BY display_order ASC, created_at ASC
      `;
    } catch (err) {
      console.warn("[adminGetProductDetails] specifications query warning:", err);
    }

    try {
      offers = await sql`
        SELECT id, product_id, title, description, discount_type, discount_value, promo_code, minimum_quantity, maximum_quantity, eligible_products, eligible_categories, start_date, end_date, is_active, display_order, terms_and_conditions
        FROM product_offers
        WHERE product_id::text = ${data.productId}
        ORDER BY display_order ASC, created_at ASC
      `;
    } catch (err) {
      console.warn("[adminGetProductDetails] offers query warning:", err);
    }

    return {
      highlights: (highlights || []).map((h: any) => ({
        id: String(h.id),
        productId: String(h.product_id),
        imageUrl: String(h.image_url),
        title: h.title ?? null,
        description: h.description ?? null,
        displayOrder: Number(h.display_order ?? 0),
        isActive: h.is_active !== false,
      })),
      specifications: (specifications || []).map((s: any) => ({
        id: String(s.id),
        productId: String(s.product_id),
        label: String(s.label),
        value: String(s.value),
        displayOrder: Number(s.display_order ?? 0),
        isActive: s.is_active !== false,
      })),
      offers: (offers || []).map((o: any) => ({
        id: String(o.id),
        productId: String(o.product_id),
        title: String(o.title),
        description: o.description ?? null,
        discountType: o.discount_type,
        discountValue: Number(o.discount_value || 0),
        promoCode: o.promo_code ?? null,
        minimumQuantity: Number(o.minimum_quantity || 1),
        maximumQuantity: o.maximum_quantity ? Number(o.maximum_quantity) : null,
        eligibleProducts: Array.isArray(o.eligible_products) ? o.eligible_products : [],
        eligibleCategories: Array.isArray(o.eligible_categories) ? o.eligible_categories : [],
        startDate: o.start_date ?? null,
        endDate: o.end_date ?? null,
        isActive: o.is_active !== false,
        displayOrder: Number(o.display_order ?? 0),
        termsAndConditions: o.terms_and_conditions ?? null,
      })),
    };
  });

export type AdminVariant = {
  id: string;
  product_id: string;
  product_name: string;
  product_image: string | null;
  is_active: boolean;
  size: string;
  color: string;
  sku: string;
  stock_quantity: number;
  reserved_stock: number;
  low_stock_threshold: number;
};

export const adminListVariants = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<AdminVariant[]> => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT 
        v.id, v.product_id, v.size, v.color, v.sku, v.stock_quantity, v.reserved_stock, v.low_stock_threshold,
        p.name as product_name, p.images as product_images, p.is_active
      FROM product_variants v
      LEFT JOIN products p ON v.product_id::text = p.id::text
      ORDER BY v.created_at ASC
    `;

    return rows.map((v: any) => {
      const images = Array.isArray(v.product_images)
        ? v.product_images
        : typeof v.product_images === "string"
          ? JSON.parse(v.product_images)
          : [];
      return {
        id: String(v.id),
        product_id: String(v.product_id),
        product_name: v.product_name ?? "Product",
        product_image: images[0] ?? null,
        is_active: Boolean(v.is_active),
        size: v.size ?? "",
        color: v.color ?? "",
        sku: v.sku ?? v.id,
        stock_quantity: Number(v.stock_quantity ?? 0),
        reserved_stock: Number(v.reserved_stock ?? 0),
        low_stock_threshold: Number(v.low_stock_threshold ?? 5),
      };
    });
  });

export const adminAddVariantInventory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { variantId: string; quantity: number; reason?: string }) => ({
    variantId: String(d.variantId),
    quantity: Math.max(1, Math.round(Number(d.quantity) || 1)),
    reason: d.reason ? String(d.reason).slice(0, 120) : "Admin manual add",
  }))
  .handler(async ({ data, context }) => {
    try {
      const res = await addInventory(context as any, {
        variantId: data.variantId,
        quantity: data.quantity,
        reason: data.reason,
      });
      try {
        const sql = getSql();
        await sql`UPDATE store_settings SET updated_at = NOW() WHERE id = 'default'`;
      } catch {
        /* non-fatal */
      }
      invalidateCatalogCache();
      logServerSyncEvent("INVENTORY_UPDATE", {
        operation: "adminAddVariantInventory",
        variantId: data.variantId,
        productId: res.productId,
        status: "SUCCESS",
        details: { quantityAdded: data.quantity, newTotal: res.current },
      });
      return res;
    } catch (err: any) {
      logServerSyncEvent("DATABASE_ERROR", {
        operation: "adminAddVariantInventory",
        variantId: data.variantId,
        status: "FAILED",
        error: err?.message || String(err),
      });
      throw err;
    }
  });

export const adminRemoveVariantInventory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { variantId: string; quantity: number; reason?: string }) => ({
    variantId: String(d.variantId),
    quantity: Math.max(1, Math.round(Number(d.quantity) || 1)),
    reason: d.reason ? String(d.reason).slice(0, 120) : "Admin manual remove",
  }))
  .handler(async ({ data, context }) => {
    try {
      const res = await removeInventory(context as any, {
        variantId: data.variantId,
        quantity: data.quantity,
        reason: data.reason,
      });
      try {
        const sql = getSql();
        await sql`UPDATE store_settings SET updated_at = NOW() WHERE id = 'default'`;
      } catch {
        /* non-fatal */
      }
      invalidateCatalogCache();
      logServerSyncEvent("INVENTORY_UPDATE", {
        operation: "adminRemoveVariantInventory",
        variantId: data.variantId,
        productId: res.productId,
        status: "SUCCESS",
        details: { quantityRemoved: data.quantity, newTotal: res.current },
      });
      return res;
    } catch (err: any) {
      logServerSyncEvent("DATABASE_ERROR", {
        operation: "adminRemoveVariantInventory",
        variantId: data.variantId,
        status: "FAILED",
        error: err?.message || String(err),
      });
      throw err;
    }
  });

export const adminSetVariantInventory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { variantId: string; quantity: number; reason?: string }) => ({
    variantId: String(d.variantId),
    quantity: Math.max(0, Math.round(Number(d.quantity) || 0)),
    reason: d.reason ? String(d.reason).slice(0, 120) : "Admin manual set",
  }))
  .handler(async ({ data, context }) => {
    try {
      const res = await setInventory(context as any, {
        variantId: data.variantId,
        quantity: data.quantity,
        reason: data.reason,
      });
      try {
        const sql = getSql();
        await sql`UPDATE store_settings SET updated_at = NOW() WHERE id = 'default'`;
      } catch {
        /* non-fatal */
      }
      invalidateCatalogCache();
      logServerSyncEvent("INVENTORY_UPDATE", {
        operation: "adminSetVariantInventory",
        variantId: data.variantId,
        productId: res.productId,
        status: "SUCCESS",
        details: { quantitySet: data.quantity, newTotal: res.current },
      });
      return res;
    } catch (err: any) {
      logServerSyncEvent("DATABASE_ERROR", {
        operation: "adminSetVariantInventory",
        variantId: data.variantId,
        status: "FAILED",
        error: err?.message || String(err),
      });
      throw err;
    }
  });

export type AdminListOrdersInput = {
  page?: number;
  limit?: number;
  q?: string;
  status?: string;
  paymentStatus?: string;
  from?: string;
  to?: string;
  view?: "active" | "deleted";
};

export type AdminListOrdersResult = {
  orders: AdminOrder[];
  totalCount: number;
  deletedCount: number;
  view: "active" | "deleted";
  page: number;
  limit: number;
  totalPages: number;
  totalRevenue: number;
};

function isPaidOrderRecord(o: any): boolean {
  const ps = String(o?.payment_status || "").trim();
  if (ps === "Paid" || ps === "Partially Refunded") return true;
  if (o?.razorpay_payment_id && String(o.razorpay_payment_id).trim().length > 0) return true;
  if (o?.paid_at) return true;
  return false;
}

export const adminListOrders = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d?: Partial<AdminListOrdersInput>) => ({
    page: Math.max(1, Number(d?.page || 1)),
    limit: Math.min(100, Math.max(1, Number(d?.limit || 25))),
    q: typeof d?.q === "string" ? d.q.trim() : "",
    status: typeof d?.status === "string" ? d.status.trim() : "",
    paymentStatus: typeof d?.paymentStatus === "string" ? d.paymentStatus.trim() : "",
    from: typeof d?.from === "string" ? d.from.trim() : "",
    to: typeof d?.to === "string" ? d.to.trim() : "",
    view: (d?.view === "deleted" ? "deleted" : "active") as "active" | "deleted",
  }))
  .handler(async ({ data, context }): Promise<AdminListOrdersResult> => {
    try {
      await assertAdmin(context as any);
      await ensureDbSchema();
      const sql = getSql();

      const page = data.page;
      const limit = data.limit;
      const offset = (page - 1) * limit;
      const view = data.view;

      const qFilter = data.q ? `%${data.q.toLowerCase()}%` : null;
      const fromDate = data.from ? new Date(data.from).toISOString() : null;
      const toDate = data.to
        ? new Date(new Date(data.to).getTime() + 86400000).toISOString()
        : null;

      let orders: any[] = [];
      let totalCount = 0;
      let totalRevenue = 0;
      let deletedCount = 0;

      try {
        const [ordersRes, aggregatesRes, deletedCountRes] = await Promise.all([
          view === "deleted"
            ? sql`
                SELECT *
                FROM orders
                WHERE deleted_at IS NOT NULL
                  AND (${data.status} = '' OR status = ${data.status})
                  AND (${data.paymentStatus} = '' OR payment_status = ${data.paymentStatus})
                  AND (${fromDate} IS NULL OR created_at >= ${fromDate})
                  AND (${toDate} IS NULL OR created_at <= ${toDate})
                  AND (
                    ${qFilter} IS NULL OR
                    LOWER(order_number) LIKE ${qFilter} OR
                    LOWER(COALESCE(invoice_number, '')) LIKE ${qFilter} OR
                    LOWER(shipping_name) LIKE ${qFilter} OR
                    LOWER(shipping_email) LIKE ${qFilter} OR
                    LOWER(shipping_phone) LIKE ${qFilter} OR
                    LOWER(COALESCE(tracking_number, '')) LIKE ${qFilter}
                  )
                ORDER BY deleted_at DESC, created_at DESC
                LIMIT ${limit}
                OFFSET ${offset}
              `
            : sql`
                SELECT *
                FROM orders
                WHERE deleted_at IS NULL
                  AND (${data.status} = '' OR status = ${data.status})
                  AND (${data.paymentStatus} = '' OR payment_status = ${data.paymentStatus})
                  AND (${fromDate} IS NULL OR created_at >= ${fromDate})
                  AND (${toDate} IS NULL OR created_at <= ${toDate})
                  AND (
                    ${qFilter} IS NULL OR
                    LOWER(order_number) LIKE ${qFilter} OR
                    LOWER(COALESCE(invoice_number, '')) LIKE ${qFilter} OR
                    LOWER(shipping_name) LIKE ${qFilter} OR
                    LOWER(shipping_email) LIKE ${qFilter} OR
                    LOWER(shipping_phone) LIKE ${qFilter} OR
                    LOWER(COALESCE(tracking_number, '')) LIKE ${qFilter}
                  )
                ORDER BY created_at DESC
                LIMIT ${limit}
                OFFSET ${offset}
              `,
          view === "deleted"
            ? sql`
                SELECT
                  COUNT(*) as total_count,
                  COALESCE(SUM(CASE WHEN status NOT IN ('Cancelled', 'Returned', 'Refunded') THEN total_amount ELSE 0 END), 0) as net_revenue
                FROM orders
                WHERE deleted_at IS NOT NULL
                  AND (${data.status} = '' OR status = ${data.status})
                  AND (${data.paymentStatus} = '' OR payment_status = ${data.paymentStatus})
                  AND (${fromDate} IS NULL OR created_at >= ${fromDate})
                  AND (${toDate} IS NULL OR created_at <= ${toDate})
                  AND (
                    ${qFilter} IS NULL OR
                    LOWER(order_number) LIKE ${qFilter} OR
                    LOWER(COALESCE(invoice_number, '')) LIKE ${qFilter} OR
                    LOWER(shipping_name) LIKE ${qFilter} OR
                    LOWER(shipping_email) LIKE ${qFilter} OR
                    LOWER(shipping_phone) LIKE ${qFilter} OR
                    LOWER(COALESCE(tracking_number, '')) LIKE ${qFilter}
                  )
              `
            : sql`
                SELECT
                  COUNT(*) as total_count,
                  COALESCE(SUM(CASE WHEN status NOT IN ('Cancelled', 'Returned', 'Refunded') THEN total_amount ELSE 0 END), 0) as net_revenue
                FROM orders
                WHERE deleted_at IS NULL
                  AND (${data.status} = '' OR status = ${data.status})
                  AND (${data.paymentStatus} = '' OR payment_status = ${data.paymentStatus})
                  AND (${fromDate} IS NULL OR created_at >= ${fromDate})
                  AND (${toDate} IS NULL OR created_at <= ${toDate})
                  AND (
                    ${qFilter} IS NULL OR
                    LOWER(order_number) LIKE ${qFilter} OR
                    LOWER(COALESCE(invoice_number, '')) LIKE ${qFilter} OR
                    LOWER(shipping_name) LIKE ${qFilter} OR
                    LOWER(shipping_email) LIKE ${qFilter} OR
                    LOWER(shipping_phone) LIKE ${qFilter} OR
                    LOWER(COALESCE(tracking_number, '')) LIKE ${qFilter}
                  )
              `,
          sql`SELECT COUNT(*) as count FROM orders WHERE deleted_at IS NOT NULL`.catch(() => [
            { count: 0 },
          ]),
        ]);

        orders = ordersRes;
        if (aggregatesRes && aggregatesRes[0]) {
          totalCount = Number(aggregatesRes[0].total_count || 0);
          totalRevenue = Number(aggregatesRes[0].net_revenue || 0);
        }
        deletedCount = Number((deletedCountRes as any)?.[0]?.count || 0);
      } catch (orderErr: any) {
        console.warn(
          "[Admin] Primary orders query warning, falling back to base select:",
          orderErr?.message,
        );
        try {
          orders =
            view === "deleted"
              ? await sql`SELECT * FROM orders WHERE deleted_at IS NOT NULL ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`
              : await sql`SELECT * FROM orders WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`;
          totalCount = orders.length;
        } catch (fbErr) {
          console.error("[Admin] Critical orders query error:", fbErr);
          return {
            orders: [],
            totalCount: 0,
            deletedCount: 0,
            view,
            page: 1,
            limit,
            totalPages: 0,
            totalRevenue: 0,
          };
        }
      }

      if (orders.length === 0) {
        return {
          orders: [],
          totalCount,
          deletedCount,
          view,
          page,
          limit,
          totalPages: Math.ceil(totalCount / limit) || 1,
          totalRevenue,
        };
      }

      const orderIds = orders.map((o) => String(o.id));

      // Fetch line items ONLY for current page orders. Exclude heavy base64 preview_data_url from initial list!
      let items: any[] = [];
      try {
        items = await sql`
          SELECT i.id, i.order_id, i.product_id, i.product_name, i.product_image, i.quantity, i.price,
            i.selected_size, i.selected_color, i.subtotal, i.design_submission_id,
            p.images as product_images_json
          FROM order_items i
          LEFT JOIN products p ON (i.product_id = p.id OR i.product_id = p.slug OR (i.product_id IS NULL AND LOWER(p.name) = LOWER(i.product_name)))
          WHERE i.order_id IN (${orderIds})
        `;
      } catch (itemErr: any) {
        console.warn(
          "[Admin] Extended order_items query warning, using direct query:",
          itemErr?.message,
        );
        try {
          items = await sql`
            SELECT * FROM order_items
            WHERE order_id IN (${orderIds})
          `;
        } catch (itemFbErr) {
          console.warn("[Admin] Fallback order_items query failed:", itemFbErr);
          items = [];
        }
      }

      const itemsByOrderId = new Map<string, AdminOrderItem[]>();
      for (const item of items) {
        const oId = String(item.order_id);
        if (!itemsByOrderId.has(oId)) itemsByOrderId.set(oId, []);

        const resolvedImg = resolveOrderItemImage({
          orderProductImage: item.product_image,
          productImagesJson: item.product_images_json,
          productId: item.product_id,
          productName: item.product_name,
        });

        itemsByOrderId.get(oId)!.push({
          id: String(item.id),
          product_id: item.product_id ? String(item.product_id) : null,
          product_name: (item.product_name as string) || "Item",
          product_image: resolvedImg,
          quantity: Number(item.quantity || 1),
          price: Number(item.price || 0),
          selected_size: (item.selected_size as string) || null,
          selected_color: (item.selected_color as string) || null,
          subtotal: Number(item.subtotal || 0),
          design_submission_id: (item.design_submission_id as string) || null,
          design_preview: null, // loaded on demand when expanded
          design_preview_images: null,
        });
      }

      // Safe lookup for orders that may have invoice records in invoices table
      const missingInvoiceOrderIds = orders
        .filter((o) => !o.invoice_number)
        .map((o) => String(o.id));
      const invoiceByOrderId = new Map<string, { invoice_number: string; invoice_date: string }>();
      if (missingInvoiceOrderIds.length > 0) {
        try {
          const invRows = await sql`
            SELECT order_id, invoice_number, invoice_date
            FROM invoices
            WHERE order_id::text = ANY(${missingInvoiceOrderIds}::text[])
          `;
          for (const inv of invRows as any[]) {
            invoiceByOrderId.set(String(inv.order_id), {
              invoice_number: inv.invoice_number,
              invoice_date: inv.invoice_date,
            });
          }
        } catch {
          // Non-fatal
        }
      }

      const mappedOrders: AdminOrder[] = orders.map((o: any) => {
        const inv = invoiceByOrderId.get(String(o.id));
        const finalInvoiceNumber = o.invoice_number || inv?.invoice_number || null;
        const finalInvoiceDate = o.invoice_date || inv?.invoice_date || null;
        return {
          id: String(o.id),
          order_number: o.order_number,
          created_at: new Date(o.created_at).toISOString(),
          total_amount: Number(o.total_amount || 0),
          subtotal: Number(o.subtotal || 0),
          discount_amount: Number(o.discount_amount || 0),
          discount_code: o.discount_code || null,
          shipping_charge: Number(o.shipping_charge || 0),
          tax_amount: Number(o.tax_amount || 0),
          currency: o.currency || "INR",
          status: o.status || "Pending",
          payment_status: o.payment_status || "Pending",
          payment_method: o.payment_method || "COD",
          stock_state: o.stock_state || "Normal",
          shipping_name: o.shipping_name || "",
          shipping_email: o.shipping_email || "",
          shipping_phone: o.shipping_phone || null,
          shipping_address: o.shipping_address || "",
          billing_address: o.billing_address || null,
          courier_name: o.courier_name || null,
          tracking_number: o.tracking_number || null,
          tracking_url: o.tracking_url || null,
          shipped_at: o.shipped_at ? new Date(o.shipped_at).toISOString() : null,
          delivered_at: o.delivered_at ? new Date(o.delivered_at).toISOString() : null,
          cancelled_at: o.cancelled_at ? new Date(o.cancelled_at).toISOString() : null,
          admin_notes: o.admin_notes || null,
          razorpay_order_id: o.razorpay_order_id || null,
          razorpay_payment_id: o.razorpay_payment_id || null,
          paid_at: o.paid_at ? new Date(o.paid_at).toISOString() : null,
          zippyy_order_id: o.zippyy_order_id || null,
          shipping_label_url: o.shipping_label_url || null,
          invoice_number: finalInvoiceNumber,
          invoice_date: finalInvoiceDate ? new Date(finalInvoiceDate).toISOString() : null,
          deleted_at: o.deleted_at ? new Date(o.deleted_at).toISOString() : null,
          deleted_by: o.deleted_by || null,
          deleted_reason: o.deleted_reason || null,
          is_paid_protected: isPaidOrderRecord(o),
          items: itemsByOrderId.get(String(o.id)) || [],
        };
      });

      return {
        orders: mappedOrders,
        totalCount,
        deletedCount,
        view,
        page,
        limit,
        totalPages: Math.ceil(totalCount / limit) || 1,
        totalRevenue,
      };
    } catch (err: any) {
      console.error("[Admin] adminListOrders error:", err);
      throw new Error(err?.message || "Failed to load orders from database");
    }
  });

export const adminGetOrderDesignPreview = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { orderId: string }) => ({ orderId: String(d.orderId) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();

    const previews = await sql`
      SELECT i.id as item_id, i.design_submission_id,
        d.preview_data_url as design_preview,
        d.preview_images as design_preview_images
      FROM order_items i
      JOIN design_submissions d ON i.design_submission_id::text = d.id::text
      WHERE i.order_id::text = ${data.orderId}
    `;

    const result: Record<
      string,
      { designPreview: string | null; designPreviewImages: Record<string, string> | null }
    > = {};

    for (const r of previews as any[]) {
      let parsedPreviewImages: Record<string, string> | null = null;
      if (r.design_preview_images) {
        if (typeof r.design_preview_images === "object") {
          parsedPreviewImages = r.design_preview_images;
        } else if (typeof r.design_preview_images === "string") {
          try {
            parsedPreviewImages = JSON.parse(r.design_preview_images);
          } catch {
            parsedPreviewImages = null;
          }
        }
      }
      result[String(r.item_id)] = {
        designPreview: r.design_preview || null,
        designPreviewImages: parsedPreviewImages,
      };
    }

    return { orderId: data.orderId, previews: result };
  });

export const adminExportOrdersCsv = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(
    (d?: { q?: string; status?: string; paymentStatus?: string; from?: string; to?: string }) => ({
      q: d?.q ? String(d.q).trim() : "",
      status: d?.status ? String(d.status).trim() : "",
      paymentStatus: d?.paymentStatus ? String(d.paymentStatus).trim() : "",
      from: d?.from ? String(d.from).trim() : "",
      to: d?.to ? String(d.to).trim() : "",
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();

    const qFilter = data.q ? `%${data.q.toLowerCase()}%` : null;
    const fromDate = data.from ? new Date(data.from).toISOString() : null;
    const toDate = data.to ? new Date(new Date(data.to).getTime() + 86400000).toISOString() : null;

    const rows = await sql`
      SELECT order_number, created_at, shipping_name, shipping_email, shipping_phone,
        status, payment_status, payment_method, razorpay_order_id, razorpay_payment_id,
        total_amount, courier_name, tracking_number, shipping_address
      FROM orders
      WHERE deleted_at IS NULL
        AND (${data.status}::text = '' OR status = ${data.status})
        AND (${data.paymentStatus}::text = '' OR payment_status = ${data.paymentStatus})
        AND (${fromDate}::timestamp with time zone IS NULL OR created_at >= ${fromDate}::timestamp with time zone)
        AND (${toDate}::timestamp with time zone IS NULL OR created_at <= ${toDate}::timestamp with time zone)
        AND (
          ${qFilter}::text IS NULL OR
          LOWER(order_number) LIKE ${qFilter} OR
          LOWER(shipping_name) LIKE ${qFilter} OR
          LOWER(shipping_email) LIKE ${qFilter} OR
          LOWER(shipping_phone) LIKE ${qFilter} OR
          LOWER(COALESCE(tracking_number, '')) LIKE ${qFilter}
        )
      ORDER BY created_at DESC
      LIMIT 5000
    `;

    const head = [
      "Order",
      "Date",
      "Customer",
      "Email",
      "Phone",
      "Status",
      "Payment",
      "Method",
      "Razorpay Order ID",
      "Razorpay Payment ID",
      "Total",
      "Courier",
      "Tracking",
      "Address",
    ];

    const lines = (rows as any[]).map((o) => [
      o.order_number,
      new Date(o.created_at).toISOString(),
      o.shipping_name,
      o.shipping_email,
      o.shipping_phone ?? "",
      o.status,
      o.payment_status,
      o.payment_method,
      o.razorpay_order_id ?? "",
      o.razorpay_payment_id ?? "",
      String(o.total_amount),
      o.courier_name ?? "",
      o.tracking_number ?? "",
      (o.shipping_address || "").replace(/\n/g, " "),
    ]);

    const csv = [head, ...lines]
      .map((r) =>
        r
          .map((c) => {
            const s = String(c ?? "");
            const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
            return `"${safe.replace(/"/g, '""')}"`;
          })
          .join(","),
      )
      .join("\n");

    return { csv, rowCount: rows.length };
  });

export type OrderPatchInput = {
  orderId: string;
  status?: string;
  paymentStatus?: string;
  paymentMethod?: string;
  courierName?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  adminNotes?: string | null;
};

export async function executeOrderShippedTransition(
  orderId: string,
  context: any,
  shippingDetails?: {
    courierName?: string | null;
    trackingNumber?: string | null;
    trackingUrl?: string | null;
  },
) {
  const sql = getSql();

  if (
    shippingDetails?.courierName ||
    shippingDetails?.trackingNumber ||
    shippingDetails?.trackingUrl
  ) {
    await sql`
      UPDATE orders
      SET status = 'Shipped',
          shipped_at = COALESCE(shipped_at, NOW()),
          courier_name = COALESCE(${shippingDetails.courierName || null}, courier_name),
          tracking_number = COALESCE(${shippingDetails.trackingNumber || null}, tracking_number),
          tracking_url = COALESCE(${shippingDetails.trackingUrl || null}, tracking_url),
          updated_at = NOW()
      WHERE id::text = ${String(orderId)}
    `;
  } else {
    await sql`
      UPDATE orders
      SET status = 'Shipped',
          shipped_at = COALESCE(shipped_at, NOW()),
          updated_at = NOW()
      WHERE id::text = ${String(orderId)}
    `;
  }

  await logAudit(context as any, "order.update", "order", orderId, {
    status: "Shipped",
    courierName: shippingDetails?.courierName,
    trackingNumber: shippingDetails?.trackingNumber,
  });

  try {
    const orderRow = await sql`
      SELECT id, order_number, shipping_email, shipping_name, user_id,
             courier_name, tracking_number, tracking_url
      FROM orders WHERE id::text = ${String(orderId)} LIMIT 1
    `;
    if (orderRow.length > 0) {
      const o = orderRow[0] as any;
      await sendOrderShipped({
        to: String(o.shipping_email || ""),
        orderNumber: String(o.order_number || ""),
        orderId: String(o.id || ""),
        customerName: String(o.shipping_name || "Customer"),
        userId: o.user_id ? String(o.user_id) : null,
        courierName: shippingDetails?.courierName ?? (o.courier_name || null),
        trackingNumber: shippingDetails?.trackingNumber ?? (o.tracking_number || null),
        trackingUrl: shippingDetails?.trackingUrl ?? (o.tracking_url || null),
      });
    }
  } catch (emailErr) {
    console.warn("[Admin] Shipped email dispatch lookup failed (non-fatal):", emailErr);
  }

  invalidateAdminDashboardCache();
}

export const adminUpdateOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: OrderPatchInput) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    const sql = getSql();
    const authCtx = context as any;

    if (data.status) {
      if (data.status === "Cancelled" || data.status === "Returned" || data.status === "Refunded") {
        await restoreOrderInventory(
          data.orderId,
          `Admin set status to ${data.status}`,
          authCtx.userId,
        );
        if (data.status === "Returned") {
          await sql`UPDATE orders SET status = 'Returned', updated_at = NOW() WHERE id::text = ${String(data.orderId)}`;
        } else if (data.status === "Refunded") {
          await sql`UPDATE orders SET status = 'Refunded', payment_status = 'Refunded', updated_at = NOW() WHERE id::text = ${String(data.orderId)}`;
        } else if (data.status === "Cancelled") {
          await sql`UPDATE orders SET status = 'Cancelled', cancelled_at = COALESCE(cancelled_at, NOW()), updated_at = NOW() WHERE id::text = ${String(data.orderId)}`;
        }
      } else if (data.status === "Shipped") {
        await executeOrderShippedTransition(data.orderId, context, {
          courierName: data.courierName,
          trackingNumber: data.trackingNumber,
          trackingUrl: data.trackingUrl,
        });
      } else if (data.status === "Delivered") {
        await sql`UPDATE orders SET status = 'Delivered', delivered_at = COALESCE(delivered_at, NOW()), updated_at = NOW() WHERE id::text = ${String(data.orderId)}`;
      } else {
        await sql`UPDATE orders SET status = ${data.status}, updated_at = NOW() WHERE id::text = ${String(data.orderId)}`;
      }
    }
    if (data.paymentStatus) {
      await sql`UPDATE orders SET payment_status = ${data.paymentStatus}, updated_at = NOW() WHERE id::text = ${String(data.orderId)}`;
    }
    if (data.status !== "Shipped") {
      if (data.courierName !== undefined) {
        await sql`UPDATE orders SET courier_name = ${data.courierName}, updated_at = NOW() WHERE id::text = ${String(data.orderId)}`;
      }
      if (data.trackingNumber !== undefined) {
        await sql`UPDATE orders SET tracking_number = ${data.trackingNumber}, updated_at = NOW() WHERE id::text = ${String(data.orderId)}`;
      }
      if (data.trackingUrl !== undefined) {
        await sql`UPDATE orders SET tracking_url = ${data.trackingUrl}, updated_at = NOW() WHERE id::text = ${String(data.orderId)}`;
      }
    }
    if (data.adminNotes !== undefined) {
      await sql`UPDATE orders SET admin_notes = ${data.adminNotes}, updated_at = NOW() WHERE id::text = ${String(data.orderId)}`;
    }

    if (data.status !== "Shipped") {
      await logAudit(context as any, "order.update", "order", data.orderId, {
        status: data.status,
      });
    }

    // Fire transactional emails on status transitions (Delivered, Cancelled, Refunded, Paid)
    if (
      data.status === "Delivered" ||
      data.status === "Cancelled" ||
      data.status === "Refunded" ||
      data.paymentStatus === "Paid"
    ) {
      try {
        const orderRow = await sql`
          SELECT id, order_number, shipping_email, shipping_name, user_id, total_amount, currency, payment_method, admin_notes
          FROM orders WHERE id::text = ${String(data.orderId)} LIMIT 1
        `;
        if (orderRow.length > 0) {
          const o = orderRow[0] as any;
          const baseOpts = {
            to: String(o.shipping_email || ""),
            orderNumber: String(o.order_number || ""),
            orderId: String(o.id || ""),
            customerName: String(o.shipping_name || "Customer"),
            userId: o.user_id ? String(o.user_id) : null,
          };
          if (data.status === "Delivered") {
            await sendOrderDelivered(baseOpts);
          } else if (data.status === "Cancelled") {
            await sendOrderCancelled({
              ...baseOpts,
              reason: data.adminNotes || "Order cancelled by store administrator",
            });
          } else if (data.status === "Refunded") {
            await sendRefundProcessed({
              ...baseOpts,
              refundAmount: Number(o.total_amount || 0).toLocaleString("en-IN"),
              currency: String(o.currency || "₹"),
            });
          } else if (data.paymentStatus === "Paid") {
            await sendPaymentConfirmation({
              ...baseOpts,
              total: Number(o.total_amount || 0).toLocaleString("en-IN"),
              currency: "₹",
              paymentMethod: String(o.payment_method || "COD"),
              transactionId: null,
            });
          }
        }
      } catch (emailErr) {
        console.warn("[Admin] Email dispatch lookup failed (non-fatal):", emailErr);
      }
    }

    invalidateAdminDashboardCache();
    return { ok: true };
  });

export const adminDispatchZippyyShipment = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { orderId: string; preferredCourierName?: string }) => ({
    orderId: String(d.orderId ?? "").trim(),
    preferredCourierName: d.preferredCourierName
      ? String(d.preferredCourierName).trim()
      : undefined,
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    const { syncOrderToZippyy } = await import("@/lib/zippyy/order-sync");
    const result = await syncOrderToZippyy(data.orderId);
    if (!result || !result.success) {
      throw new Error(result?.message || "Failed to dispatch shipment with Zippyy.");
    }

    await executeOrderShippedTransition(data.orderId, context, {
      courierName: result.courierName,
      trackingNumber: result.awbNumber,
      trackingUrl: result.awbNumber ? `https://zippyy.in/track/${result.awbNumber}` : null,
    });

    logServerSyncEvent("ADMIN_MUTATION", {
      operation: "adminDispatchZippyyShipment",
      status: "SUCCESS",
      details: {
        orderId: data.orderId,
        awb: result.awbNumber,
        carrier: result.courierName,
      },
    });

    return {
      success: true,
      awbNumber: result.awbNumber,
      courierName: result.courierName,
      shippingLabelUrl: result.shippingLabelUrl,
      trackingUrl: result.awbNumber ? `https://zippyy.in/track/${result.awbNumber}` : undefined,
      status: "Shipped",
    };
  });

export const adminBulkUpdateOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { orderIds: string[]; status: string }) => ({
    orderIds: (d.orderIds ?? []).map(String).slice(0, 200),
    status: String(d.status),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    const sql = getSql();
    const authCtx = context as any;
    if (!data.orderIds.length) return { ok: true, updated: 0 };

    if (data.status === "Cancelled" || data.status === "Returned" || data.status === "Refunded") {
      for (const orderId of data.orderIds) {
        await restoreOrderInventory(
          orderId,
          `Admin bulk ${data.status.toLowerCase()}`,
          authCtx.userId,
        );
      }
      for (const orderId of data.orderIds) {
        if (data.status === "Returned") {
          await sql`UPDATE orders SET status = 'Returned', updated_at = NOW() WHERE id::text = ${orderId}`;
        } else if (data.status === "Refunded") {
          await sql`UPDATE orders SET status = 'Refunded', payment_status = 'Refunded', updated_at = NOW() WHERE id::text = ${orderId}`;
        } else if (data.status === "Cancelled") {
          await sql`UPDATE orders SET status = 'Cancelled', cancelled_at = COALESCE(cancelled_at, NOW()), updated_at = NOW() WHERE id::text = ${orderId}`;
        }
      }
    } else {
      for (const orderId of data.orderIds) {
        if (data.status === "Shipped") {
          await sql`UPDATE orders SET status = 'Shipped', shipped_at = COALESCE(shipped_at, NOW()), updated_at = NOW() WHERE id::text = ${orderId}`;
        } else if (data.status === "Delivered") {
          await sql`UPDATE orders SET status = 'Delivered', delivered_at = COALESCE(delivered_at, NOW()), updated_at = NOW() WHERE id::text = ${orderId}`;
        } else {
          await sql`UPDATE orders SET status = ${data.status}, updated_at = NOW() WHERE id::text = ${orderId}`;
        }
      }
    }

    await logAudit(context as any, "order.bulk_update", "order", null, {
      status: data.status,
      count: data.orderIds.length,
    });
    invalidateAdminDashboardCache();
    return { ok: true, updated: data.orderIds.length };
  });

export const adminListInventoryTransactions = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .inputValidator(
    (d?: { productId?: string; variantId?: string; orderId?: string; limit?: number }) => ({
      productId: d?.productId ? String(d.productId) : undefined,
      variantId: d?.variantId ? String(d.variantId) : undefined,
      orderId: d?.orderId ? String(d.orderId) : undefined,
      limit: d?.limit ? Number(d.limit) : 50,
    }),
  )
  .handler(async ({ data, context }): Promise<InventoryTransactionRecord[]> => {
    return await listInventoryTransactions(context as any, data);
  });

export const adminGetDesign = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    const sql = getSql();
    const rows = await sql`
      SELECT id, color_name, placement, product_title, preview_data_url, canvases, created_at, customer_email, customer_name
      FROM design_submissions
      WHERE id::text = ${String(data.id)}
      LIMIT 1
    `;
    return rows[0] || null;
  });

export type AdminOfferRecord = {
  id: string;
  productId: string;
  productName: string;
  productSlug: string;
  title: string;
  description: string | null;
  discountType: "percentage" | "fixed_amount" | "buy_x_get_y" | "flat_price" | "coupon";
  discountValue: number;
  promoCode: string | null;
  minimumQuantity: number;
  maximumQuantity: number | null;
  eligibleProducts: string[];
  eligibleCategories: string[];
  startDate: string | null;
  endDate: string | null;
  isActive: boolean;
  displayOrder: number;
  termsAndConditions: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export const adminListAllOffers = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<AdminOfferRecord[]> => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();
    let rows: any[] = [];
    try {
      rows = await sql`
        SELECT 
          o.id, o.product_id, o.title, o.description, o.discount_type, o.discount_value, o.promo_code,
          o.minimum_quantity, o.maximum_quantity, o.eligible_products, o.eligible_categories,
          o.start_date, o.end_date, o.is_active, o.display_order, o.terms_and_conditions,
          o.created_at, o.updated_at,
          p.name as product_name, p.slug as product_slug
        FROM product_offers o
        LEFT JOIN products p ON o.product_id::text = p.id::text
        ORDER BY o.display_order ASC, o.created_at DESC
      `;
    } catch (err) {
      console.warn("[adminListAllOffers] query warning:", err);
    }

    return (rows || []).map((o: any) => ({
      id: String(o.id),
      productId: String(o.product_id),
      productName: o.product_name || "Unassigned / General",
      productSlug: o.product_slug || "",
      title: String(o.title),
      description: o.description ?? null,
      discountType: (o.discount_type as any) || "percentage",
      discountValue: Number(o.discount_value || 0),
      promoCode: o.promo_code ?? null,
      minimumQuantity: Number(o.minimum_quantity || 1),
      maximumQuantity: o.maximum_quantity ? Number(o.maximum_quantity) : null,
      eligibleProducts: Array.isArray(o.eligible_products)
        ? o.eligible_products
        : typeof o.eligible_products === "string"
          ? (() => {
              try {
                return JSON.parse(o.eligible_products);
              } catch {
                return [];
              }
            })()
          : [],
      eligibleCategories: Array.isArray(o.eligible_categories)
        ? o.eligible_categories
        : typeof o.eligible_categories === "string"
          ? (() => {
              try {
                return JSON.parse(o.eligible_categories);
              } catch {
                return [];
              }
            })()
          : [],
      startDate: o.start_date ?? null,
      endDate: o.end_date ?? null,
      isActive: o.is_active !== false && o.is_active !== 0 && o.is_active !== "0",
      displayOrder: Number(o.display_order ?? 0),
      termsAndConditions: o.terms_and_conditions ?? null,
      createdAt: o.created_at,
      updatedAt: o.updated_at,
    }));
  });

export const adminSaveOffer = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: any) => d)
  .handler(async ({ data, context }): Promise<{ success: boolean; id: string }> => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();

    const id = data.id || `off_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const productId = String(data.productId || "").trim();
    if (!productId) {
      throw new Error("Product ID is required for offer association.");
    }
    const title = String(data.title || "").trim();
    if (!title) {
      throw new Error("Offer title is required.");
    }
    const description = data.description ? String(data.description).trim() : null;
    const discountType = data.discountType || "percentage";
    const discountValue = Number(data.discountValue ?? 0);
    const promoCode = data.promoCode ? String(data.promoCode).trim().toUpperCase() : null;
    const minimumQuantity = Number(data.minimumQuantity ?? 1);
    const maximumQuantity = data.maximumQuantity ? Number(data.maximumQuantity) : null;
    const eligibleProducts = JSON.stringify(
      Array.isArray(data.eligibleProducts) ? data.eligibleProducts : [],
    );
    const eligibleCategories = JSON.stringify(
      Array.isArray(data.eligibleCategories) ? data.eligibleCategories : [],
    );
    const startDate = data.startDate ? String(data.startDate) : null;
    const endDate = data.endDate ? String(data.endDate) : null;
    const isActive = data.isActive !== false ? 1 : 0;
    const displayOrder = Number(data.displayOrder ?? 0);
    const termsAndConditions = data.termsAndConditions
      ? String(data.termsAndConditions).trim()
      : null;

    const existing = await sql`SELECT id FROM product_offers WHERE id = ${id} LIMIT 1`;
    if (existing && existing.length > 0) {
      await sql`
        UPDATE product_offers SET
          product_id = ${productId},
          title = ${title},
          description = ${description},
          discount_type = ${discountType},
          discount_value = ${discountValue},
          promo_code = ${promoCode},
          minimum_quantity = ${minimumQuantity},
          maximum_quantity = ${maximumQuantity},
          eligible_products = ${eligibleProducts},
          eligible_categories = ${eligibleCategories},
          start_date = ${startDate},
          end_date = ${endDate},
          is_active = ${isActive},
          display_order = ${displayOrder},
          terms_and_conditions = ${termsAndConditions},
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ${id}
      `;
    } else {
      await sql`
        INSERT INTO product_offers (
          id, product_id, title, description, discount_type, discount_value, promo_code,
          minimum_quantity, maximum_quantity, eligible_products, eligible_categories,
          start_date, end_date, is_active, display_order, terms_and_conditions,
          created_at, updated_at
        ) VALUES (
          ${id}, ${productId}, ${title}, ${description}, ${discountType}, ${discountValue}, ${promoCode},
          ${minimumQuantity}, ${maximumQuantity}, ${eligibleProducts}, ${eligibleCategories},
          ${startDate}, ${endDate}, ${isActive}, ${displayOrder}, ${termsAndConditions},
          CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        )
      `;
    }

    try {
      await sql`UPDATE store_settings SET updated_at = NOW() WHERE id = 'default'`;
    } catch {
      /* non-fatal */
    }

    invalidateCatalogCache();
    return { success: true, id };
  });

export const adminToggleOfferStatus = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { offerId: string; isActive: boolean }) => ({
    offerId: String(d.offerId),
    isActive: Boolean(d.isActive),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    const sql = getSql();
    const activeVal = data.isActive ? 1 : 0;
    await sql`
      UPDATE product_offers 
      SET is_active = ${activeVal}, updated_at = CURRENT_TIMESTAMP 
      WHERE id = ${data.offerId}
    `;

    try {
      await sql`UPDATE store_settings SET updated_at = NOW() WHERE id = 'default'`;
    } catch {
      /* non-fatal */
    }

    invalidateCatalogCache();
    return { success: true };
  });

export const adminDeleteOffer = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { offerId: string }) => ({ offerId: String(d.offerId) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    const sql = getSql();
    await sql`DELETE FROM product_offers WHERE id = ${data.offerId}`;

    try {
      await sql`UPDATE store_settings SET updated_at = NOW() WHERE id = 'default'`;
    } catch {
      /* non-fatal */
    }

    invalidateCatalogCache();
    return { success: true };
  });

// ============================================================================
// ORDER SOFT DELETE, RESTORE & PERMANENT DELETE (PROTECTED AUDIT FLOW)
// ============================================================================

export async function adminSoftDeleteOrderCore(params: {
  orderId: string;
  reason?: string | null;
  actorEmail: string;
  context?: any;
}) {
  const orderId = String(params.orderId || "").trim();
  if (!orderId) throw new Error("Order ID is required.");
  const cleanReason = params.reason ? String(params.reason).trim().slice(0, 300) : null;

  await ensureDbSchema();
  const sql = getSql();

  const existing = (await sql`
    SELECT * FROM orders WHERE id::text = ${orderId} LIMIT 1
  `) as any[];

  if (!existing || existing.length === 0) {
    throw new Error("Order not found.");
  }

  const order = existing[0];
  if (order.deleted_at) {
    throw new Error(`Order #${order.order_number || order.id} is already in Deleted Orders.`);
  }

  // Non-destructive soft deletion ONLY:
  // Never triggers refunds, never cancels shipments, never modifies inventory or customer profiles.
  await sql`
    UPDATE orders
    SET deleted_at = NOW(),
        deleted_by = ${params.actorEmail},
        deleted_reason = ${cleanReason},
        updated_at = NOW()
    WHERE id::text = ${orderId} AND deleted_at IS NULL
  `;

  invalidateAdminDashboardCache();

  if (params.context) {
    await logAudit(
      params.context as any,
      "order.soft_delete",
      "order",
      String(order.id),
      {
        orderNumber: order.order_number,
        customerName: order.shipping_name,
        totalAmount: Number(order.total_amount || 0),
        status: order.status,
        paymentStatus: order.payment_status,
        reason: cleanReason,
      },
      {
        module: "Orders",
        targetName: String(order.order_number || order.id),
      },
    ).catch(() => {});
  }

  return {
    ok: true as const,
    id: String(order.id),
    orderNumber: String(order.order_number || order.id),
    customerName: String(order.shipping_name || "Customer"),
  };
}

export async function adminRestoreOrderCore(params: {
  orderId: string;
  actorEmail: string;
  context?: any;
}) {
  const orderId = String(params.orderId || "").trim();
  if (!orderId) throw new Error("Order ID is required.");

  await ensureDbSchema();
  const sql = getSql();

  const existing = (await sql`
    SELECT * FROM orders WHERE id::text = ${orderId} LIMIT 1
  `) as any[];

  if (!existing || existing.length === 0) {
    throw new Error("Order not found.");
  }

  const order = existing[0];
  if (!order.deleted_at) {
    throw new Error(`Order #${order.order_number || order.id} is already active.`);
  }

  await sql`
    UPDATE orders
    SET deleted_at = NULL,
        deleted_by = NULL,
        deleted_reason = NULL,
        updated_at = NOW()
    WHERE id::text = ${orderId} AND deleted_at IS NOT NULL
  `;

  invalidateAdminDashboardCache();

  if (params.context) {
    await logAudit(
      params.context as any,
      "order.restore",
      "order",
      String(order.id),
      {
        orderNumber: order.order_number,
        customerName: order.shipping_name,
        restoredBy: params.actorEmail,
      },
      {
        module: "Orders",
        targetName: String(order.order_number || order.id),
      },
    ).catch(() => {});
  }

  return {
    ok: true as const,
    id: String(order.id),
    orderNumber: String(order.order_number || order.id),
  };
}

export async function adminPermanentlyDeleteOrderCore(params: {
  orderId: string;
  confirmOrderNumber: string;
  actorEmail: string;
  context?: any;
}) {
  const orderId = String(params.orderId || "").trim();
  const confirmOrderNumber = String(params.confirmOrderNumber || "").trim();
  if (!orderId) throw new Error("Order ID is required.");
  if (!confirmOrderNumber) {
    throw new Error("Enter the order number to confirm permanent deletion.");
  }

  await ensureDbSchema();
  const sql = getSql();

  const existing = (await sql`
    SELECT * FROM orders WHERE id::text = ${orderId} LIMIT 1
  `) as any[];

  if (!existing || existing.length === 0) {
    throw new Error("Order not found.");
  }

  const order = existing[0];
  if (!order.deleted_at) {
    throw new Error("Move this order to Deleted Orders before attempting permanent deletion.");
  }

  const expectedCode = String(order.order_number || order.id).trim().toUpperCase();
  if (confirmOrderNumber.toUpperCase() !== expectedCode) {
    throw new Error(
      `Confirmation mismatch. Type "${order.order_number || order.id}" exactly to confirm.`,
    );
  }

  // Strictly protect paid orders & settled financial records from accidental permanent deletion
  if (isPaidOrderRecord(order)) {
    throw new Error(
      `Order #${order.order_number || order.id} has a Paid financial record and cannot be permanently deleted. Keep it archived or restore it instead.`,
    );
  }

  let hasPaidLedgerRecord = false;
  try {
    const payRows = (await sql`
      SELECT id, status, razorpay_payment_id
      FROM payments
      WHERE order_id::text = ${orderId}
    `) as any[];
    hasPaidLedgerRecord = (payRows || []).some((p) => {
      const st = String(p?.status || "").trim();
      return (
        st === "Paid" ||
        st === "Partially Refunded" ||
        (p?.razorpay_payment_id && String(p.razorpay_payment_id).trim().length > 0)
      );
    });
  } catch {
    /* non-fatal if payments table unavailable in fallback */
  }

  let hasPaidInvoiceRecord = false;
  try {
    const invRows = (await sql`
      SELECT id, payment_status
      FROM invoices
      WHERE order_id::text = ${orderId}
    `) as any[];
    hasPaidInvoiceRecord = (invRows || []).some((inv) => {
      const st = String(inv?.payment_status || "").trim().toLowerCase();
      return st === "paid" || st === "partially refunded";
    });
  } catch {
    /* non-fatal */
  }

  if (hasPaidLedgerRecord || hasPaidInvoiceRecord) {
    throw new Error(
      `Order #${order.order_number || order.id} is linked to a paid financial or tax invoice record and cannot be permanently deleted.`,
    );
  }

  // Remove only line items for eligible unpaid/test soft-deleted order without altering product stock
  await sql`DELETE FROM order_items WHERE order_id::text = ${orderId}`;
  await sql`DELETE FROM orders WHERE id::text = ${orderId}`;

  invalidateAdminDashboardCache();

  if (params.context) {
    await logAudit(
      params.context as any,
      "order.permanent_delete",
      "order",
      String(order.id),
      {
        orderNumber: order.order_number,
        customerName: order.shipping_name,
        totalAmount: Number(order.total_amount || 0),
        paymentStatus: order.payment_status,
        status: order.status,
        deletedBy: params.actorEmail,
      },
      {
        module: "Orders",
        targetName: String(order.order_number || order.id),
      },
    ).catch(() => {});
  }

  return {
    ok: true as const,
    id: String(order.id),
    orderNumber: String(order.order_number || order.id),
  };
}

export const adminSoftDeleteOrder = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { orderId: string; reason?: string | null }) => ({
    orderId: String(d.orderId || "").trim(),
    reason: typeof d.reason === "string" ? d.reason.trim() : null,
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "orders", "delete");
    const authCtx = context as any;
    const actorEmail = authCtx?.user?.email || authCtx?.userId || "Admin";
    return adminSoftDeleteOrderCore({
      orderId: data.orderId,
      reason: data.reason,
      actorEmail: String(actorEmail),
      context,
    });
  });

export const adminRestoreOrder = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { orderId: string }) => ({
    orderId: String(d.orderId || "").trim(),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "orders", "edit");
    const authCtx = context as any;
    const actorEmail = authCtx?.user?.email || authCtx?.userId || "Admin";
    return adminRestoreOrderCore({
      orderId: data.orderId,
      actorEmail: String(actorEmail),
      context,
    });
  });

export const adminPermanentlyDeleteOrder = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { orderId: string; confirmOrderNumber: string }) => ({
    orderId: String(d.orderId || "").trim(),
    confirmOrderNumber: String(d.confirmOrderNumber || "").trim(),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "orders", "delete");
    const authCtx = context as any;
    const actorEmail = authCtx?.user?.email || authCtx?.userId || "Admin";
    return adminPermanentlyDeleteOrderCore({
      orderId: data.orderId,
      confirmOrderNumber: data.confirmOrderNumber,
      actorEmail: String(actorEmail),
      context,
    });
  });
