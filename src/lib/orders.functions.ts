import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth-middleware";
import {
  sendOrderConfirmation,
  sendAdminNewOrderNotification,
  sendAdminPaymentEventNotification,
  sendOrderCancelled,
} from "@/lib/email";
import {
  deductOrderInventory,
  restoreOrderInventory,
  InventoryError,
} from "@/lib/inventory.service";
import {
  validateAndCalculateCoupon,
  invalidateCouponCache,
  normalizeCouponCode,
  toPaise,
  fromPaise,
} from "@/lib/coupons.functions";
import { getActiveBundleRulesForServer } from "@/lib/bundles.functions";
import {
  calculateBundleDiscounts,
  calculateGstAmount,
  type PromotionItemInput,
} from "@/lib/promotions";
import { getPublicWebsiteConfig } from "@/lib/website-config.functions";
import { FALLBACK_PRODUCTS } from "@/lib/fallback-products";
import { getSql, ensureDbSchema } from "@/lib/db";
import { invalidateAdminDashboardCache } from "@/lib/admin-dashboard.functions";
import { invalidateCatalogCache } from "@/lib/catalog";
import {
  invalidateRecommendationCache,
  recordOrderRecommendationPurchases,
} from "@/lib/recommendations.functions";

function extractRecommendedSource(attrs?: Array<{ key: string; value: string }>): string | null {
  if (!Array.isArray(attrs)) return null;
  const hit = attrs.find((a) => a?.key === "rec_source" && typeof a?.value === "string");
  const val = hit?.value ? hit.value.trim().slice(0, 60) : "";
  return val || null;
}

export function extractPrimaryImage(images: unknown): string | null {
  if (!images) return null;
  let arr: unknown[] = [];
  if (Array.isArray(images)) {
    arr = images;
  } else if (typeof images === "string") {
    const trimmed = images.trim();
    if (
      trimmed.startsWith("http://") ||
      trimmed.startsWith("https://") ||
      trimmed.startsWith("/") ||
      trimmed.startsWith("data:image/")
    ) {
      return trimmed;
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) arr = parsed;
      else if (typeof parsed === "string") return parsed;
      else if (parsed && typeof parsed === "object") {
        const obj = parsed as any;
        const u = obj.url || obj.src || obj.image || obj.secure_url;
        if (typeof u === "string" && u.trim()) return u.trim();
      }
    } catch {
      if (
        trimmed.length > 3 &&
        (trimmed.endsWith(".jpg") ||
          trimmed.endsWith(".jpeg") ||
          trimmed.endsWith(".png") ||
          trimmed.endsWith(".webp") ||
          trimmed.endsWith(".avif"))
      ) {
        return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
      }
      return null;
    }
  }
  if (arr.length === 0) return null;
  const first = arr[0];
  if (typeof first === "string" && first.trim()) {
    const s = first.trim();
    if (
      s.startsWith("http://") ||
      s.startsWith("https://") ||
      s.startsWith("/") ||
      s.startsWith("data:image/")
    ) {
      return s;
    }
    return `/${s}`;
  }
  if (first && typeof first === "object") {
    const obj = first as any;
    const url = obj.url || obj.src || obj.image || obj.secure_url;
    if (typeof url === "string" && url.trim()) return url.trim();
  }
  return null;
}

export function getFallbackProductImage(productId: string | null): string | null {
  if (!productId) return null;
  const cleanId = productId.toLowerCase().trim();
  const fb = FALLBACK_PRODUCTS.find(
    (p) => p.id.toLowerCase() === cleanId || p.slug.toLowerCase() === cleanId,
  );
  return fb?.images?.[0] || null;
}

export function getFallbackProductImageByName(name: string | null): string | null {
  if (!name) return null;
  const cleanName = name.toLowerCase().trim();
  // 1. Exact or substring match
  const fb = FALLBACK_PRODUCTS.find((p) => {
    const pName = p.name.toLowerCase().trim();
    return pName === cleanName || cleanName.includes(pName) || pName.includes(cleanName);
  });
  if (fb?.images?.[0]) return fb.images[0];

  // 2. Score by matching distinctive words
  const GENERIC = new Set([
    "tee",
    "shirt",
    "t-shirt",
    "graphic",
    "oversized",
    "tee-shirt",
    "cotton",
    "printed",
  ]);
  const words = cleanName
    .split(/[\s\-_]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !GENERIC.has(w));

  let bestProduct: (typeof FALLBACK_PRODUCTS)[0] | null = null;
  let bestScore = 0;

  for (const p of FALLBACK_PRODUCTS) {
    const pLower = p.name.toLowerCase();
    const pSlug = p.slug.toLowerCase();
    let score = 0;
    for (const w of words) {
      if (pLower.includes(w) || pSlug.includes(w)) {
        score++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestProduct = p;
    }
  }

  if (bestProduct?.images?.[0] && bestScore > 0) {
    return bestProduct.images[0];
  }

  return null;
}

export function resolveOrderItemImage(options: {
  designPreview?: string | null;
  orderProductImage?: string | null;
  productImagesJson?: unknown;
  productId?: string | null;
  productName?: string | null;
}): string {
  // Priority 1: Custom design preview (if item has custom artwork preview)
  if (
    options.designPreview &&
    typeof options.designPreview === "string" &&
    options.designPreview.trim() &&
    !options.designPreview.includes("[object Object]")
  ) {
    return options.designPreview.trim();
  }

  // Priority 2: Stored order product image snapshot (historical snapshot)
  // Must NOT be a broken placeholder, numeric corrupted count, or object string
  if (options.orderProductImage && typeof options.orderProductImage === "string") {
    const trimmed = options.orderProductImage.trim();
    const isCorrupted =
      trimmed.length < 4 ||
      trimmed.includes("[object Object]") ||
      trimmed.endsWith("/placeholder-tee.jpg") ||
      trimmed === "placeholder-tee.jpg" ||
      /^\d+$/.test(trimmed);

    if (!isCorrupted) {
      return trimmed;
    }
  }

  // Priority 3: Product's current primary image from products table (via JOIN)
  const primaryFromProduct = extractPrimaryImage(options.productImagesJson);
  if (primaryFromProduct) {
    if (primaryFromProduct.startsWith("data:image/") && options.productId) {
      return `/api/public/product-image?id=${encodeURIComponent(options.productId)}&idx=0`;
    }
    return primaryFromProduct;
  }

  // Priority 4: Fallback products definition by ID or slug
  const fallbackFromCatalog = getFallbackProductImage(options.productId || null);
  if (fallbackFromCatalog) {
    return fallbackFromCatalog;
  }

  // Priority 5: Fallback products definition by product title/name
  const fallbackByName = getFallbackProductImageByName(options.productName || null);
  if (fallbackByName) {
    return fallbackByName;
  }

  // Priority 6: Clean fallback image that exists
  return "/products/zoro-black-1.jpg";
}

export type OrderLineItem = {
  title: string;
  quantity: number;
  imageUrl: string | null;
  size: string | null;
  color: string | null;
  designSubmissionId: string | null;
  price: { amount: string; currencyCode: string } | null;
};

export type CustomerOrder = {
  id: string;
  name: string;
  processedAt: string;
  financialStatus: string | null;
  fulfillmentStatus: string | null;
  paymentMethod: string | null;
  subtotal: { amount: string; currencyCode: string };
  discount: { amount: string; currencyCode: string; code?: string | null };
  shippingCharge: { amount: string; currencyCode: string };
  taxAmount: { amount: string; currencyCode: string };
  total: { amount: string; currencyCode: string };
  shipping: {
    name: string;
    email: string;
    phone: string | null;
    address: string;
  };
  billingAddress: string | null;
  courierName: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  invoiceNumber?: string | null;
  invoiceDate?: string | null;
  lineItems: OrderLineItem[];
};

export type PlaceOrderInput = {
  shippingName: string;
  shippingEmail: string;
  shippingPhone?: string | null;
  shippingAddress: string;
  items: Array<{
    productId: string | null;
    productHandle?: string | null;
    designSubmissionId?: string | null;
    productName: string;
    productImage?: string | null;
    quantity: number;
    price: number;
    selectedSize?: string | null;
    selectedColor?: string | null;
    attributes?: Array<{ key: string; value: string }>;
  }>;
  shipping?: number;
  currency?: string;
  couponCode?: string | null;
  subtotal?: number;
  discountAmount?: number;
  taxAmount?: number;
  finalAmount?: number;
};

export const getMyOrders = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<CustomerOrder[]> => {
    try {
      await ensureDbSchema();
      const sql = getSql();
      const authCtx = context as any;
      const userId = String(authCtx.userId || "");
      const userEmail = String(authCtx.user?.email || "")
        .toLowerCase()
        .trim();

      // Opportunistic safe link: if legacy orders exist with matching verified email but unassigned user_id, associate them
      if (userId && userEmail) {
        try {
          await sql`
            UPDATE orders
            SET user_id = ${userId}
            WHERE (user_id IS NULL OR user_id = '' OR user_id = ${userEmail})
              AND LOWER(shipping_email) = ${userEmail}
          `;
        } catch {
          // non-fatal
        }
      }

      let orders: any[] = [];
      try {
        // Primary query: loads orders and joins invoices table to ensure invoice data is always available
        orders = await sql`
          SELECT o.id, o.order_number, o.created_at, o.subtotal, o.discount_amount, o.discount_code,
            o.shipping_charge, o.tax_amount, o.total_amount, o.currency, o.status, o.payment_status,
            o.payment_method, o.shipping_name, o.shipping_email, o.shipping_phone, o.shipping_address,
            o.billing_address, o.courier_name, o.tracking_number, o.tracking_url,
            o.shipped_at, o.delivered_at, o.cancelled_at, o.invoice_number, o.invoice_date,
            inv.invoice_number as inv_table_invoice_number, inv.invoice_date as inv_table_invoice_date
          FROM orders o
          LEFT JOIN invoices inv ON o.id::text = inv.order_id::text
          WHERE o.deleted_at IS NULL
            AND (
              o.user_id::text = ${userId}
              OR (o.user_id IS NULL AND LOWER(o.shipping_email) = ${userEmail})
              OR (o.user_id::text = ${userEmail})
            )
          ORDER BY o.created_at DESC
        `;
      } catch (colErr: any) {
        console.warn(
          "[Orders] Primary orders query with invoice columns failed, falling back to base columns + invoices join:",
          colErr?.message,
        );
        try {
          // Fallback 1: If orders table does not yet have invoice_number/invoice_date columns,
          // retrieve base fields and join invoices table so invoice details are still populated seamlessly
          orders = await sql`
            SELECT o.id, o.order_number, o.created_at, o.subtotal, o.discount_amount, o.discount_code,
              o.shipping_charge, o.tax_amount, o.total_amount, o.currency, o.status, o.payment_status,
              o.payment_method, o.shipping_name, o.shipping_email, o.shipping_phone, o.shipping_address,
              o.billing_address, o.courier_name, o.tracking_number, o.tracking_url,
              o.shipped_at, o.delivered_at, o.cancelled_at,
              inv.invoice_number as inv_table_invoice_number, inv.invoice_date as inv_table_invoice_date
            FROM orders o
            LEFT JOIN invoices inv ON o.id::text = inv.order_id::text
            WHERE o.deleted_at IS NULL
              AND (
                o.user_id::text = ${userId}
                OR (o.user_id IS NULL AND LOWER(o.shipping_email) = ${userEmail})
                OR (o.user_id::text = ${userEmail})
              )
            ORDER BY o.created_at DESC
          `;
        } catch (joinErr: any) {
          console.warn(
            "[Orders] Invoices join query failed, falling back to basic orders select:",
            joinErr?.message,
          );
          // Fallback 2: Base columns only without joining invoices
          orders = await sql`
            SELECT o.id, o.order_number, o.created_at, o.subtotal, o.discount_amount, o.discount_code,
              o.shipping_charge, o.tax_amount, o.total_amount, o.currency, o.status, o.payment_status,
              o.payment_method, o.shipping_name, o.shipping_email, o.shipping_phone, o.shipping_address,
              o.billing_address, o.courier_name, o.tracking_number, o.tracking_url,
              o.shipped_at, o.delivered_at, o.cancelled_at
            FROM orders o
            WHERE o.user_id::text = ${userId}
               OR (o.user_id IS NULL AND LOWER(o.shipping_email) = ${userEmail})
               OR (o.user_id::text = ${userEmail})
            ORDER BY o.created_at DESC
          `;
        }
      }

      if (!orders || orders.length === 0) return [];

      const orderIds = orders.map((o: any) => String(o.id));
      let items: any[] = [];
      try {
        items = await sql`
          SELECT i.order_id, i.product_id, i.product_name, i.product_image, i.quantity, i.price, i.selected_size, i.selected_color,
            i.design_submission_id, d.preview_data_url, p.images as product_images_json
          FROM order_items i
          LEFT JOIN design_submissions d ON i.design_submission_id::text = d.id::text
          LEFT JOIN products p ON (i.product_id::text = p.id::text OR i.product_id::text = p.slug::text OR (i.product_id IS NULL AND LOWER(p.name) = LOWER(i.product_name)))
          WHERE i.order_id::text = ANY(${orderIds}::text[])
        `;
      } catch (itemErr: any) {
        console.warn("[Orders] Items by ANY failed, falling back to IN query:", itemErr?.message);
        try {
          items = await sql`
            SELECT i.order_id, i.product_id, i.product_name, i.product_image, i.quantity, i.price, i.selected_size, i.selected_color,
              i.design_submission_id, d.preview_data_url, p.images as product_images_json
            FROM order_items i
            LEFT JOIN design_submissions d ON i.design_submission_id::text = d.id::text
            LEFT JOIN products p ON (i.product_id::text = p.id::text OR i.product_id::text = p.slug::text OR (i.product_id IS NULL AND LOWER(p.name) = LOWER(i.product_name)))
            WHERE i.order_id IN (
              SELECT id FROM orders
              WHERE deleted_at IS NULL
                AND (
                  user_id::text = ${userId}
                  OR (user_id IS NULL AND LOWER(shipping_email) = ${userEmail})
                  OR (user_id::text = ${userEmail})
                )
            )
          `;
        } catch {
          items = [];
        }
      }

      const itemsByOrderId = new Map<string, OrderLineItem[]>();
      for (const item of items as any[]) {
        const oId = String(item.order_id);
        if (!itemsByOrderId.has(oId)) itemsByOrderId.set(oId, []);
        const currency = "INR";
        const finalImg = resolveOrderItemImage({
          designPreview: item.preview_data_url,
          orderProductImage: item.product_image,
          productImagesJson: item.product_images_json,
          productId: item.product_id,
          productName: item.product_name,
        });

        itemsByOrderId.get(oId)!.push({
          title: item.product_name,
          quantity: Number(item.quantity || 1),
          imageUrl: finalImg,
          size: item.selected_size || null,
          color: item.selected_color || null,
          designSubmissionId: item.design_submission_id || null,
          price: { amount: String(item.price || 0), currencyCode: currency },
        });
      }

      return orders.map((o: any) => {
        const currency = o.currency || "INR";
        const invNumber = o.invoice_number || o.inv_table_invoice_number || null;
        const invDate = o.invoice_date || o.inv_table_invoice_date || null;
        return {
          id: String(o.id),
          name: o.order_number,
          processedAt: new Date(o.created_at).toISOString(),
          financialStatus: o.payment_status || "Pending",
          fulfillmentStatus: o.status || "Pending",
          paymentMethod: o.payment_method || null,
          subtotal: { amount: String(o.subtotal || o.total_amount || 0), currencyCode: currency },
          discount: {
            amount: String(o.discount_amount || 0),
            currencyCode: currency,
            code: o.discount_code || null,
          },
          shippingCharge: { amount: String(o.shipping_charge || 0), currencyCode: currency },
          taxAmount: { amount: String(o.tax_amount || 0), currencyCode: currency },
          total: { amount: String(o.total_amount || 0), currencyCode: currency },
          shipping: {
            name: o.shipping_name || "",
            email: o.shipping_email || "",
            phone: o.shipping_phone || null,
            address: o.shipping_address || "",
          },
          billingAddress: o.billing_address || null,
          courierName: o.courier_name || null,
          trackingNumber: o.tracking_number || null,
          trackingUrl: o.tracking_url || null,
          shippedAt: o.shipped_at ? new Date(o.shipped_at).toISOString() : null,
          deliveredAt: o.delivered_at ? new Date(o.delivered_at).toISOString() : null,
          cancelledAt: o.cancelled_at ? new Date(o.cancelled_at).toISOString() : null,
          invoiceNumber: invNumber,
          invoiceDate: invDate ? new Date(invDate).toISOString() : null,
          lineItems: itemsByOrderId.get(String(o.id)) || [],
        };
      });
    } catch (e: any) {
      console.error("[Customer Orders] getMyOrders error:", e);
      throw new Error(e?.message || "Failed to load your orders.");
    }
  });

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function sanitizeItemAttributes(attrs: unknown): Array<{ key: string; value: string }> {
  if (!Array.isArray(attrs)) return [];
  return attrs
    .filter((a) => a && typeof a.key === "string" && typeof a.value === "string")
    .slice(0, 10)
    .map((a) => ({
      key: String(a.key).trim().slice(0, 40),
      value: String(a.value).trim().slice(0, 120),
    }));
}

export async function claimCouponSlotIdempotently(
  sql: any,
  params: {
    couponId: string;
    orderId: string;
    customerId: string | null;
    customerEmail: string;
    couponCode: string;
    discountAmount: number;
    orderAmount: number;
  },
): Promise<{ ok: boolean; alreadyClaimed?: boolean }> {
  const usageId = `usg_${params.orderId}`;
  try {
    const existingUsage = await sql`
      SELECT id FROM coupon_usage WHERE order_id = ${params.orderId} LIMIT 1
    `;
    if (existingUsage && existingUsage.length > 0) {
      return { ok: true, alreadyClaimed: true };
    }
  } catch {
    /* ignore lookup miss and attempt conditional update */
  }

  const nowIso = new Date().toISOString();
  const updateRes = await sql`
    UPDATE coupons
    SET used_count = used_count + 1, updated_at = NOW()
    WHERE id = ${params.couponId}
      AND is_active = ${true}
      AND (usage_limit IS NULL OR used_count < usage_limit)
      AND (starts_at IS NULL OR starts_at <= ${nowIso})
      AND (expires_at IS NULL OR expires_at >= ${nowIso})
    RETURNING id, used_count
  `;

  if (!updateRes || updateRes.length === 0) {
    return { ok: false };
  }

  await sql`
    INSERT INTO coupon_usage (
      id, coupon_id, order_id, customer_id, customer_email, coupon_code, discount_amount, order_amount, used_at
    ) VALUES (
      ${usageId}, ${params.couponId}, ${params.orderId}, ${params.customerId},
      ${String(params.customerEmail || "").toLowerCase().trim()},
      ${normalizeCouponCode(params.couponCode)}, ${Number(params.discountAmount || 0)},
      ${Number(params.orderAmount || 0)}, NOW()
    ) ON CONFLICT (id) DO NOTHING;
  `;

  invalidateCouponCache();
  return { ok: true };
}

export async function computeAuthoritativeOrderTotals(params: {
  items: Array<{
    productId: string | null;
    productHandle?: string | null;
    productName: string;
    price: number;
    quantity: number;
    subtotal: number;
    selectedSize?: string | null;
    selectedColor?: string | null;
    attributes?: Array<{ key: string; value: string }>;
  }>;
  slugById: Map<string, string>;
  categoryById?: Map<string, string>;
  departmentById?: Map<string, string>;
  couponCode: string | null;
  shippingEmail: string;
  customerUserId: string;
  clientShipping?: number;
}) {
  const {
    items,
    slugById,
    categoryById,
    departmentById,
    couponCode,
    shippingEmail,
    customerUserId,
    clientShipping,
  } = params;
  const subtotalPaise = items.reduce(
    (sum, i) => sum + toPaise(i.price) * Math.max(0, Math.floor(Number(i.quantity) || 0)),
    0,
  );
  const subtotal = fromPaise(subtotalPaise);

  const promoItems: PromotionItemInput[] = items.map((i) => ({
    productId: i.productId,
    productHandle: i.productHandle || (i.productId ? slugById.get(i.productId) : null) || undefined,
    variantId: `${i.productId || i.productName}__${i.selectedSize || ""}__${i.selectedColor || ""}`,
    productName: i.productName,
    price: i.price,
    quantity: i.quantity,
    attributes: i.attributes,
  }));

  let bundleDiscountPaise = 0;
  try {
    const bundleRules = await getActiveBundleRulesForServer();
    const bundleRes = calculateBundleDiscounts(promoItems, bundleRules);
    bundleDiscountPaise = Math.max(
      0,
      Math.min(subtotalPaise, toPaise(bundleRes?.discountAmount || 0)),
    );
  } catch (bundleErr) {
    console.warn("[Orders] Bundle discount calculation warning:", bundleErr);
    bundleDiscountPaise = 0;
  }
  const bundleDiscount = fromPaise(bundleDiscountPaise);

  let couponDiscountPaise = 0;
  let appliedCoupon: any = null;
  let eligibleAmount = subtotal;

  const cleanCouponCode = couponCode ? normalizeCouponCode(couponCode) : null;
  if (cleanCouponCode) {
    const remainingAfterPromosPaise = Math.max(0, subtotalPaise - bundleDiscountPaise);
    const couponRes = await validateAndCalculateCoupon({
      code: cleanCouponCode,
      items: items.map((i) => ({
        productId: i.productId,
        productHandle: i.productHandle || (i.productId ? slugById.get(i.productId) : null) || null,
        quantity: i.quantity,
        price: i.price,
        productName: i.productName,
        category:
          (i.productId && categoryById?.get(i.productId)) ||
          (i.productHandle && categoryById?.get(i.productHandle)) ||
          null,
        department:
          (i.productId && departmentById?.get(i.productId)) ||
          (i.productHandle && departmentById?.get(i.productHandle)) ||
          null,
      })),
      subtotal: fromPaise(remainingAfterPromosPaise),
      customerEmail: shippingEmail,
      customerId: customerUserId,
      hasIncompatiblePromoActive: bundleDiscountPaise > 0,
    });

    if (!couponRes.valid) {
      throw new Error(couponRes.error || "Invalid coupon code.");
    }

    couponDiscountPaise = Math.max(
      0,
      Math.min(remainingAfterPromosPaise, Number(couponRes.discountPaise || toPaise(couponRes.discountAmount))),
    );
    appliedCoupon = couponRes.coupon;
    eligibleAmount = couponRes.eligibleSubtotal;
  }

  const couponDiscount = fromPaise(couponDiscountPaise);
  const safeDiscountPaise = Math.min(subtotalPaise, Math.max(0, bundleDiscountPaise + couponDiscountPaise));
  const safeDiscountAmount = fromPaise(safeDiscountPaise);
  const finalSubtotalPaise = Math.max(0, subtotalPaise - safeDiscountPaise);
  const finalSubtotal = fromPaise(finalSubtotalPaise);

  const shippingPaise =
    finalSubtotal >= 1999 || finalSubtotal === 0
      ? 0
      : clientShipping !== undefined && clientShipping >= 0
        ? toPaise(clientShipping)
        : toPaise(79);
  const shipping = fromPaise(shippingPaise);
  const taxAmount = calculateGstAmount(finalSubtotal);
  const taxPaise = toPaise(taxAmount);
  const totalPaise = Math.max(0, finalSubtotalPaise + shippingPaise + taxPaise);
  const total = fromPaise(totalPaise);

  const codeParts: string[] = [];
  if (bundleDiscountPaise > 0) codeParts.push("BUNDLE");
  if (appliedCoupon?.code) codeParts.push(appliedCoupon.code);
  const discountCode = codeParts.length > 0 ? codeParts.join("+") : null;

  const discountType = appliedCoupon
    ? appliedCoupon.discountType
    : bundleDiscountPaise > 0
      ? "BUNDLE"
      : null;

  const discountValue = appliedCoupon
    ? appliedCoupon.discountValue
    : bundleDiscountPaise > 0
      ? bundleDiscount
      : null;

  return {
    subtotal,
    bundleDiscount,
    couponDiscount,
    appliedCoupon,
    eligibleAmount,
    safeDiscountAmount,
    totalDiscount: safeDiscountAmount,
    finalSubtotal,
    shipping,
    taxAmount,
    total,
    totalPaise,
    finalAmount: total,
    discountCode,
    discountType,
    discountValue,
  };
}

export const placeOrder = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: PlaceOrderInput) => {
    const name = str(d?.shippingName, 120);
    const email = str(d?.shippingEmail, 255);
    const address = str(d?.shippingAddress, 1000);
    if (!name || !email || !address) throw new Error("Missing shipping details");
    if (!Array.isArray(d.items) || d.items.length === 0) throw new Error("Your bag is empty");
    if (d.items.length > 50)
      throw new Error("Order item limit exceeded (maximum 50 items allowed per order).");
    return {
      shippingName: name,
      shippingEmail: email,
      shippingPhone: d.shippingPhone
        ? String(d.shippingPhone)
            .replace(/[^\d+\-\s()]/g, "")
            .slice(0, 20)
        : null,
      shippingAddress: address,
      currency: str(d.currency, 8) || "INR",
      shipping: Number.isFinite(d.shipping)
        ? Number(d.shipping)
        : d?.shipping !== undefined && Number.isFinite(Number(d.shipping))
          ? Number(d.shipping)
          : undefined,
      discountAmount: Number.isFinite(Number(d?.discountAmount)) ? Number(d.discountAmount) : 0,
      subtotal: Number.isFinite(Number(d?.subtotal)) ? Number(d.subtotal) : undefined,
      taxAmount: Number.isFinite(Number(d?.taxAmount)) ? Number(d.taxAmount) : 0,
      finalAmount: Number.isFinite(Number(d?.finalAmount)) ? Number(d.finalAmount) : undefined,
      couponCode: d.couponCode ? str(d.couponCode, 50).toUpperCase().replace(/\s+/g, "") : null,
      items: d.items.map((i) => ({
        productId: typeof i.productId === "string" ? i.productId : null,
        productHandle: typeof i.productHandle === "string" ? i.productHandle.slice(0, 200) : null,
        designSubmissionId: typeof i.designSubmissionId === "string" ? i.designSubmissionId : null,
        productName: str(i.productName, 200) || "Item",
        productImage: typeof i.productImage === "string" ? i.productImage.slice(0, 2000) : null,
        quantity: Math.max(1, Math.min(99, Math.round(Number(i.quantity) || 1))),
        selectedSize: str(i.selectedSize, 40) || null,
        selectedColor: str(i.selectedColor, 40) || null,
        attributes: sanitizeItemAttributes(i.attributes),
      })),
    };
  })
  .handler(async ({ data, context }) => {
    await ensureDbSchema();
    const sql = getSql();

    const productIds = Array.from(
      new Set(
        data.items
          .flatMap((i) => [i.productId, i.productHandle])
          .filter((v): v is string => !!v),
      ),
    );
    const priceById = new Map<string, number>();
    const slugById = new Map<string, string>();
    const categoryById = new Map<string, string>();
    const departmentById = new Map<string, string>();
    const imageById = new Map<string, string>();
    if (productIds.length) {
      const prods = await sql`
        SELECT id, slug, name, category, department, price, images FROM products
        WHERE id::text = ANY(${productIds}::text[]) OR slug::text = ANY(${productIds}::text[])
      `;
      for (const p of prods as any[]) {
        const pId = String(p.id);
        const pSlug = p.slug ? String(p.slug) : "";
        const pCat = p.category ? String(p.category) : "";
        const pDept = p.department ? String(p.department).toLowerCase() : "";
        const pName = p.name ? String(p.name).toLowerCase().trim() : "";
        priceById.set(pId, Number(p.price || 0));
        if (pCat) {
          categoryById.set(pId, pCat);
          if (pSlug) categoryById.set(pSlug, pCat);
        }
        if (pDept) {
          departmentById.set(pId, pDept);
          if (pSlug) departmentById.set(pSlug, pDept);
        }
        if (pSlug) {
          priceById.set(pSlug, Number(p.price || 0));
          slugById.set(pId, pSlug);
          slugById.set(pSlug, pSlug);
        }

        let primaryImg =
          extractPrimaryImage(p.images) ||
          getFallbackProductImage(pId) ||
          (pSlug ? getFallbackProductImage(pSlug) : null);
        if (primaryImg) {
          if (primaryImg.startsWith("data:image/")) {
            primaryImg = `/api/public/product-image?id=${encodeURIComponent(pId)}&idx=0`;
          }
          imageById.set(pId, primaryImg);
          if (pSlug) imageById.set(pSlug, primaryImg);
          if (pName) imageById.set(`name:${pName}`, primaryImg);
        }
      }
    }

    const CUSTOM_PRICE = 1499;
    const items = data.items.map((i) => {
      const price =
        (i.productId ? priceById.get(i.productId) : null) ??
        (i.productName ? priceById.get(i.productName) : null) ??
        CUSTOM_PRICE;

      const productPrimaryImg =
        (i.productId ? imageById.get(i.productId) : null) ||
        (i.productName ? imageById.get(`name:${i.productName.toLowerCase().trim()}`) : null) ||
        getFallbackProductImage(i.productId) ||
        getFallbackProductImageByName(i.productName);

      let finalSnapshot = typeof i.productImage === "string" ? i.productImage.trim() : null;
      if (
        !finalSnapshot ||
        finalSnapshot.length < 5 ||
        finalSnapshot.includes("[object Object]") ||
        finalSnapshot.endsWith("/placeholder-tee.jpg") ||
        finalSnapshot === "placeholder-tee.jpg" ||
        /^\d+$/.test(finalSnapshot)
      ) {
        finalSnapshot = productPrimaryImg;
      }
      if (!finalSnapshot && !i.designSubmissionId) {
        finalSnapshot = productPrimaryImg || "/products/zoro-black-1.jpg";
      }

      return {
        ...i,
        price,
        subtotal: price * i.quantity,
        resolvedProductImage: finalSnapshot,
        recommendedSource: extractRecommendedSource(i.attributes),
      };
    });

    const authCtx = context as any;
    const customerUserId = String(authCtx?.userId || "usr_guest");
    const clientShipping = Number.isFinite(Number(data.shipping))
      ? Number(data.shipping)
      : undefined;

    const {
      subtotal,
      couponDiscount,
      appliedCoupon,
      eligibleAmount,
      safeDiscountAmount,
      totalDiscount,
      finalSubtotal,
      shipping,
      taxAmount,
      total,
      finalAmount,
      discountCode,
      discountType,
      discountValue,
    } = await computeAuthoritativeOrderTotals({
      items,
      slugById,
      categoryById,
      departmentById,
      couponCode: data.couponCode,
      shippingEmail: data.shippingEmail,
      customerUserId,
      clientShipping,
    });

    const orderId = `ord_${Date.now().toString(36)}_${Math.floor(100000 + Math.random() * 900000)}`;
    const orderNumber = `RIO-${Date.now().toString(36).toUpperCase()}`;

    // Atomically check and deduct inventory before finalizing the order
    try {
      await deductOrderInventory(
        orderId,
        items.map((i) => ({
          productId: i.productId,
          productName: i.productName,
          quantity: i.quantity,
          selectedSize: i.selectedSize,
          selectedColor: i.selectedColor,
        })),
        customerUserId,
      );
    } catch (err) {
      if (err instanceof InventoryError) {
        throw new Error(err.message);
      }
      throw new Error("Unable to reserve inventory for your items. Please try again.");
    }

    // Atomically claim coupon slot with race-condition & duplicate-order protection
    if (appliedCoupon) {
      const claimed = await claimCouponSlotIdempotently(sql, {
        couponId: appliedCoupon.id,
        orderId,
        customerId: customerUserId,
        customerEmail: data.shippingEmail,
        couponCode: appliedCoupon.code,
        discountAmount: couponDiscount,
        orderAmount: total,
      });

      if (!claimed.ok) {
        await restoreOrderInventory(
          orderId,
          "Coupon limit reached during checkout",
          authCtx.userId,
        ).catch(() => {});
        throw new Error("The coupon has reached its maximum usage limit or has expired.");
      }
    }

    await sql`
      INSERT INTO orders (
        id, user_id, order_number, subtotal, discount_amount, discount_code, coupon_id,
        discount_type, discount_value, eligible_amount, original_subtotal, final_subtotal,
        shipping_charge, tax_amount, total_amount, currency, status, payment_status,
        payment_method, stock_state, shipping_name, shipping_email, shipping_phone, shipping_address
      ) VALUES (
        ${orderId}, ${customerUserId}, ${orderNumber}, ${subtotal}, ${safeDiscountAmount}, ${discountCode}, ${appliedCoupon ? appliedCoupon.id : null},
        ${discountType}, ${discountValue}, ${eligibleAmount}, ${subtotal}, ${finalSubtotal},
        ${shipping}, ${taxAmount}, ${total}, ${data.currency}, 'Pending', 'Pending', 'COD', 'Deducted',
        ${data.shippingName}, ${data.shippingEmail}, ${data.shippingPhone}, ${data.shippingAddress}
      );
    `;

    for (const i of items) {
      const itemId = `item_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      await sql`
        INSERT INTO order_items (
          id, order_id, product_id, design_submission_id, product_name, product_image, quantity, price, selected_size, selected_color, subtotal, recommended_source
        ) VALUES (
          ${itemId}, ${orderId}, ${i.productId}, ${i.designSubmissionId}, ${i.productName}, ${i.resolvedProductImage},
          ${i.quantity}, ${i.price}, ${i.selectedSize}, ${i.selectedColor}, ${i.subtotal}, ${i.recommendedSource}
        );
      `;
    }

    await recordOrderRecommendationPurchases({ orderId, sqlInstance: sql }).catch(() => {});

    // Correlate consented analytics session strictly in isolate memory for verified webhook completion fallback
    try {
      const { runAnalyticsInBackground, rememberConsentedOrderSession } = await import(
        "@/lib/visitor-analytics.server"
      );
      const srvMod = await import("@tanstack/react-start/server").catch(() => null);
      const srvReq = typeof srvMod?.getRequest === "function" ? srvMod.getRequest() : null;
      runAnalyticsInBackground(
        rememberConsentedOrderSession({
          orderId,
          request: srvReq,
          userId: customerUserId,
        }),
      );
    } catch {
      /* ignore analytics error */
    }

    // Clear cart in Neon DB
    await sql`
      INSERT INTO carts (user_id, items, updated_at)
      VALUES (${authCtx.userId}, '[]'::jsonb, NOW())
      ON CONFLICT (user_id) DO UPDATE SET items = '[]'::jsonb, updated_at = NOW();
    `;

    // Non-blocking verified COD purchase analytics attribution
    try {
      const { runAnalyticsInBackground, emitVerifiedServerPurchaseEvent } = await import(
        "@/lib/visitor-analytics.server"
      );
      const srvMod = await import("@tanstack/react-start/server").catch(() => null);
      const srvReq = typeof srvMod?.getRequest === "function" ? srvMod.getRequest() : null;
      runAnalyticsInBackground(
        emitVerifiedServerPurchaseEvent({
          orderId,
          userId: customerUserId,
          isStaffUser: Boolean((authCtx as any)?.isAdmin),
          totalAmount: total,
          currency: data.currency || "INR",
          paymentMethod: "Cash on Delivery (COD)",
          couponCode: appliedCoupon ? appliedCoupon.code : null,
          couponDiscount: safeDiscountAmount,
          items: items.map((i) => ({
            productId: i.productId,
            productName: i.productName,
            selectedSize: i.selectedSize,
            selectedColor: i.selectedColor,
            quantity: i.quantity,
            price: i.price,
          })),
          request: srvReq,
        }),
      );
    } catch {
      /* analytics failures must never interrupt order completion */
    }

    const templateData = {
      orderNumber,
      createdAt: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      customerName: data.shippingName,
      customerEmail: data.shippingEmail,
      customerPhone: data.shippingPhone || null,
      shippingAddress: data.shippingAddress,
      paymentMethod: "Cash on Delivery (COD)",
      subtotal: subtotal.toLocaleString("en-IN"),
      discountAmount: safeDiscountAmount > 0 ? safeDiscountAmount.toLocaleString("en-IN") : null,
      couponCode: appliedCoupon ? appliedCoupon.code : null,
      shippingCharge: shipping.toLocaleString("en-IN"),
      total: total.toLocaleString("en-IN"),
      currency: data.currency,
      hasCustomDesign: items.some((i) => !!i.designSubmissionId),
      items: items.map((i) => ({
        name: i.productName,
        quantity: i.quantity,
        size: i.selectedSize || null,
        color: i.selectedColor || null,
        price: i.price.toLocaleString("en-IN"),
        subtotal: i.subtotal.toLocaleString("en-IN"),
        isCustomDesign: !!i.designSubmissionId,
      })),
    };

    // Automatically generate invoice for the order
    let invoiceNumber: string | null = null;
    let invoiceDate: string | null = null;
    try {
      const { getOrCreateInvoiceForOrder } = await import("@/lib/invoice/invoice.server");
      const inv = await getOrCreateInvoiceForOrder(orderId);
      invoiceNumber = inv.invoiceNumber;
      invoiceDate = inv.invoiceDate;
    } catch (invErr) {
      console.warn("[Invoice] Auto generation warning on placeOrder:", invErr);
    }

    // Dispatch customer order confirmation and admin notifications (awaited to ensure Cloudflare Worker delivers)
    try {
      await Promise.allSettled([
        sendOrderConfirmation({
          to: data.shippingEmail,
          orderNumber,
          orderId,
          invoiceNumber: invoiceNumber ?? undefined,
          customerName: data.shippingName,
          shippingAddress: data.shippingAddress,
          items: items.map((i) => ({
            name: i.productName,
            quantity: i.quantity,
            size: i.selectedSize ?? null,
            color: i.selectedColor ?? null,
            price: i.price.toLocaleString("en-IN"),
          })),
          subtotal: subtotal.toLocaleString("en-IN"),
          discountAmount: safeDiscountAmount > 0 ? safeDiscountAmount.toLocaleString("en-IN") : null,
          discountCode: appliedCoupon ? appliedCoupon.code : null,
          shippingCharge: shipping.toLocaleString("en-IN"),
          taxAmount:
            taxAmount > 0
              ? taxAmount.toLocaleString("en-IN", {
                  minimumFractionDigits: Number.isInteger(taxAmount) ? 0 : 2,
                  maximumFractionDigits: 2,
                })
              : null,
          total: total.toLocaleString("en-IN", {
            minimumFractionDigits: Number.isInteger(total) ? 0 : 2,
            maximumFractionDigits: 2,
          }),
          currency: "₹",
          paymentMethod: "Cash on Delivery (COD)",
          paymentStatus: "Confirmed",
          userId: customerUserId,
        }),
        sendAdminNewOrderNotification({
          orderNumber,
          orderId,
          createdAt: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
          customerName: data.shippingName,
          customerEmail: data.shippingEmail,
          customerPhone: data.shippingPhone || null,
          shippingAddress: data.shippingAddress,
          paymentMethod: "Cash on Delivery (COD)",
          paymentStatus: "Pending",
          subtotal: subtotal.toLocaleString("en-IN"),
          discountAmount: safeDiscountAmount > 0 ? safeDiscountAmount.toLocaleString("en-IN") : null,
          couponCode: appliedCoupon ? appliedCoupon.code : null,
          shippingCharge: shipping.toLocaleString("en-IN"),
          taxAmount:
            taxAmount > 0
              ? taxAmount.toLocaleString("en-IN", {
                  minimumFractionDigits: Number.isInteger(taxAmount) ? 0 : 2,
                  maximumFractionDigits: 2,
                })
              : null,
          total: total.toLocaleString("en-IN", {
            minimumFractionDigits: Number.isInteger(total) ? 0 : 2,
            maximumFractionDigits: 2,
          }),
          currency: data.currency,
          hasCustomDesign: items.some((i) => !!i.designSubmissionId),
          items: items.map((i) => ({
            name: i.productName,
            quantity: i.quantity,
            size: i.selectedSize || null,
            color: i.selectedColor || null,
            price: i.price.toLocaleString("en-IN"),
            subtotal: i.subtotal.toLocaleString("en-IN"),
            isCustomDesign: !!i.designSubmissionId,
          })),
        }),
      ]);
    } catch (err) {
      console.warn("[Order Service] Order email notice:", err);
    }

    invalidateAdminDashboardCache();
    invalidateCatalogCache();
    invalidateRecommendationCache();

    return {
      ok: true,
      orderId,
      orderNumber,
      invoiceNumber: invoiceNumber ?? undefined,
      invoiceDate: invoiceDate ?? undefined,
      subtotal,
      total,
      finalAmount,
      shipping,
      shippingAmount: shipping,
      taxAmount,
      discountAmount: safeDiscountAmount,
      couponCode: appliedCoupon?.code ?? null,
    };
  });

export const createOnlineOrder = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: PlaceOrderInput) => {
    const name = str(d?.shippingName, 120);
    const email = str(d?.shippingEmail, 255);
    const address = str(d?.shippingAddress, 1000);
    if (!name || !email || !address) throw new Error("Missing shipping details");
    if (!Array.isArray(d.items) || d.items.length === 0) throw new Error("Your bag is empty");
    if (d.items.length > 50)
      throw new Error("Order item limit exceeded (maximum 50 items allowed per order).");
    return {
      shippingName: name,
      shippingEmail: email,
      shippingPhone: d.shippingPhone
        ? String(d.shippingPhone)
            .replace(/[^\d+\-\s()]/g, "")
            .slice(0, 20)
        : null,
      shippingAddress: address,
      currency: str(d.currency, 8) || "INR",
      shipping: Number.isFinite(d.shipping)
        ? Number(d.shipping)
        : d?.shipping !== undefined && Number.isFinite(Number(d.shipping))
          ? Number(d.shipping)
          : undefined,
      discountAmount: Number.isFinite(Number(d?.discountAmount)) ? Number(d.discountAmount) : 0,
      subtotal: Number.isFinite(Number(d?.subtotal)) ? Number(d.subtotal) : undefined,
      taxAmount: Number.isFinite(Number(d?.taxAmount)) ? Number(d.taxAmount) : 0,
      finalAmount: Number.isFinite(Number(d?.finalAmount)) ? Number(d.finalAmount) : undefined,
      couponCode: d.couponCode ? str(d.couponCode, 50).toUpperCase().replace(/\s+/g, "") : null,
      items: d.items.map((i) => ({
        productId: typeof i.productId === "string" ? i.productId : null,
        productHandle: typeof i.productHandle === "string" ? i.productHandle.slice(0, 200) : null,
        designSubmissionId: typeof i.designSubmissionId === "string" ? i.designSubmissionId : null,
        productName: str(i.productName, 200) || "Item",
        productImage: typeof i.productImage === "string" ? i.productImage.slice(0, 2000) : null,
        quantity: Math.max(1, Math.min(99, Math.round(Number(i.quantity) || 1))),
        selectedSize: str(i.selectedSize, 40) || null,
        selectedColor: str(i.selectedColor, 40) || null,
        attributes: sanitizeItemAttributes(i.attributes),
      })),
    };
  })
  .handler(async ({ data, context }) => {
    await ensureDbSchema();
    const sql = getSql();
    const authCtx = context as any;

    const productIds = Array.from(
      new Set(
        data.items
          .flatMap((i) => [i.productId, i.productHandle])
          .filter((v): v is string => !!v),
      ),
    );
    const priceById = new Map<string, number>();
    const slugById = new Map<string, string>();
    const categoryById = new Map<string, string>();
    const departmentById = new Map<string, string>();
    const imageById = new Map<string, string>();
    if (productIds.length) {
      const prods = await sql`
        SELECT id, slug, name, category, department, price, images FROM products
        WHERE id::text = ANY(${productIds}::text[]) OR slug::text = ANY(${productIds}::text[])
      `;
      for (const p of prods as any[]) {
        const pId = String(p.id);
        const pSlug = p.slug ? String(p.slug) : "";
        const pCat = p.category ? String(p.category) : "";
        const pDept = p.department ? String(p.department).toLowerCase() : "";
        const pName = p.name ? String(p.name).toLowerCase().trim() : "";
        priceById.set(pId, Number(p.price || 0));
        if (pCat) {
          categoryById.set(pId, pCat);
          if (pSlug) categoryById.set(pSlug, pCat);
        }
        if (pDept) {
          departmentById.set(pId, pDept);
          if (pSlug) departmentById.set(pSlug, pDept);
        }
        if (pSlug) {
          priceById.set(pSlug, Number(p.price || 0));
          slugById.set(pId, pSlug);
          slugById.set(pSlug, pSlug);
        }

        let primaryImg =
          extractPrimaryImage(p.images) ||
          getFallbackProductImage(pId) ||
          (pSlug ? getFallbackProductImage(pSlug) : null);
        if (primaryImg) {
          if (primaryImg.startsWith("data:image/")) {
            primaryImg = `/api/public/product-image?id=${encodeURIComponent(pId)}&idx=0`;
          }
          imageById.set(pId, primaryImg);
          if (pSlug) imageById.set(pSlug, primaryImg);
          if (pName) imageById.set(`name:${pName}`, primaryImg);
        }
      }
    }

    const CUSTOM_PRICE = 1499;
    const items = data.items.map((i) => {
      const price =
        (i.productId ? priceById.get(i.productId) : null) ??
        (i.productName ? priceById.get(i.productName) : null) ??
        CUSTOM_PRICE;

      const productPrimaryImg =
        (i.productId ? imageById.get(i.productId) : null) ||
        (i.productName ? imageById.get(`name:${i.productName.toLowerCase().trim()}`) : null) ||
        getFallbackProductImage(i.productId) ||
        getFallbackProductImageByName(i.productName);

      let finalSnapshot = typeof i.productImage === "string" ? i.productImage.trim() : null;
      if (
        !finalSnapshot ||
        finalSnapshot.length < 5 ||
        finalSnapshot.includes("[object Object]") ||
        finalSnapshot.endsWith("/placeholder-tee.jpg") ||
        finalSnapshot === "placeholder-tee.jpg" ||
        /^\d+$/.test(finalSnapshot)
      ) {
        finalSnapshot = productPrimaryImg;
      }
      if (!finalSnapshot && !i.designSubmissionId) {
        finalSnapshot = productPrimaryImg || "/products/zoro-black-1.jpg";
      }

      return {
        ...i,
        price,
        subtotal: price * i.quantity,
        resolvedProductImage: finalSnapshot,
        recommendedSource: extractRecommendedSource(i.attributes),
      };
    });

    const customerUserId = String(authCtx?.userId || "usr_guest");
    const clientShipping = Number.isFinite(Number(data.shipping))
      ? Number(data.shipping)
      : undefined;

    const {
      subtotal,
      appliedCoupon,
      eligibleAmount,
      safeDiscountAmount,
      totalDiscount,
      finalSubtotal,
      shipping,
      taxAmount,
      total,
      totalPaise,
      finalAmount,
      discountCode,
      discountType,
      discountValue,
    } = await computeAuthoritativeOrderTotals({
      items,
      slugById,
      categoryById,
      departmentById,
      couponCode: data.couponCode,
      shippingEmail: data.shippingEmail,
      customerUserId,
      clientShipping,
    });
    const amountInPaise = totalPaise;

    const orderId = `ord_${Date.now().toString(36)}_${Math.floor(100000 + Math.random() * 900000)}`;
    const orderNumber = `RIO-${Date.now().toString(36).toUpperCase()}`;

    // Create Razorpay Order via official API
    let razorpayOrder: any;
    let activeRazorpayKeyId = "";
    try {
      const { createRazorpayOrder, getRazorpayKeyId } = await import("@/lib/razorpay.server");
      activeRazorpayKeyId = getRazorpayKeyId();
      razorpayOrder = await createRazorpayOrder({
        amountInPaise,
        currency: "INR",
        receipt: orderNumber,
        notes: {
          orderId,
          orderNumber,
          userId: customerUserId,
          customerEmail: data.shippingEmail,
        },
      });
    } catch (rzpErr: any) {
      console.error("[Orders] Failed to create Razorpay order:", rzpErr);
      throw new Error(
        rzpErr.message || "Failed to initialize payment with Razorpay. Please try again.",
      );
    }

    // Record order in database in Pending payment state
    try {
      await sql`
        INSERT INTO orders (
          id, user_id, order_number, subtotal, discount_amount, discount_code, coupon_id,
          discount_type, discount_value, eligible_amount, original_subtotal, final_subtotal,
          shipping_charge, tax_amount, total_amount, currency, status, payment_status,
          payment_method, stock_state, razorpay_order_id, payment_gateway, shipping_name,
          shipping_email, shipping_phone, shipping_address
        ) VALUES (
          ${orderId}, ${customerUserId}, ${orderNumber}, ${subtotal}, ${safeDiscountAmount},
          ${discountCode}, ${appliedCoupon ? appliedCoupon.id : null},
          ${discountType}, ${discountValue},
          ${eligibleAmount}, ${subtotal}, ${finalSubtotal}, ${shipping}, ${taxAmount}, ${total}, ${data.currency},
          'Pending', 'Pending', 'Online Payment', 'Pending', ${razorpayOrder.id}, 'Razorpay',
          ${data.shippingName}, ${data.shippingEmail}, ${data.shippingPhone}, ${data.shippingAddress}
        );
      `;
    } catch (insertErr: any) {
      if (
        insertErr?.message?.includes("payment_gateway") ||
        insertErr?.message?.includes("razorpay") ||
        insertErr?.message?.includes("column")
      ) {
        console.warn(
          "[Orders] Adding missing columns to orders relation dynamically:",
          insertErr?.message,
        );
        try {
          await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_gateway TEXT DEFAULT 'Razorpay'`;
          await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_order_id TEXT`;
          await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_payment_id TEXT`;
          await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_signature TEXT`;
          await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_at TIMESTAMP WITH TIME ZONE`;
          await sql`CREATE INDEX IF NOT EXISTS idx_orders_razorpay_order_id ON orders (razorpay_order_id)`;
        } catch (alterErr) {
          console.warn("[Orders] Dynamic schema migration warning:", alterErr);
        }
        await sql`
          INSERT INTO orders (
            id, user_id, order_number, subtotal, discount_amount, discount_code, coupon_id,
            discount_type, discount_value, eligible_amount, original_subtotal, final_subtotal,
            shipping_charge, tax_amount, total_amount, currency, status, payment_status,
            payment_method, stock_state, razorpay_order_id, payment_gateway, shipping_name,
            shipping_email, shipping_phone, shipping_address
          ) VALUES (
            ${orderId}, ${customerUserId}, ${orderNumber}, ${subtotal}, ${safeDiscountAmount},
            ${discountCode}, ${appliedCoupon ? appliedCoupon.id : null},
            ${discountType}, ${discountValue},
            ${eligibleAmount}, ${subtotal}, ${finalSubtotal}, ${shipping}, ${taxAmount}, ${total}, ${data.currency},
            'Pending', 'Pending', 'Online Payment', 'Pending', ${razorpayOrder.id}, 'Razorpay',
            ${data.shippingName}, ${data.shippingEmail}, ${data.shippingPhone}, ${data.shippingAddress}
          );
        `;
      } else {
        throw insertErr;
      }
    }

    for (const i of items) {
      const itemId = `item_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      await sql`
        INSERT INTO order_items (
          id, order_id, product_id, design_submission_id, product_name, product_image, quantity, price, selected_size, selected_color, subtotal, recommended_source
        ) VALUES (
          ${itemId}, ${orderId}, ${i.productId}, ${i.designSubmissionId}, ${i.productName}, ${i.resolvedProductImage},
          ${i.quantity}, ${i.price}, ${i.selectedSize}, ${i.selectedColor}, ${i.subtotal}, ${i.recommendedSource}
        );
      `;
    }

    // Correlate consented analytics session strictly in isolate memory for verified webhook completion fallback
    try {
      const { runAnalyticsInBackground, rememberConsentedOrderSession } = await import(
        "@/lib/visitor-analytics.server"
      );
      const srvMod = await import("@tanstack/react-start/server").catch(() => null);
      const srvReq = typeof srvMod?.getRequest === "function" ? srvMod.getRequest() : null;
      runAnalyticsInBackground(
        rememberConsentedOrderSession({
          orderId,
          request: srvReq,
          userId: customerUserId,
        }),
      );
    } catch {
      /* ignore analytics error */
    }

    return {
      ok: true,
      orderId,
      orderNumber,
      razorpayOrderId: razorpayOrder.id,
      razorpayKeyId: activeRazorpayKeyId,
      amount: amountInPaise,
      currency: "INR",
      customerName: data.shippingName,
      customerEmail: data.shippingEmail,
      customerPhone: data.shippingPhone || "",
      subtotal,
      total,
      finalAmount,
      discountAmount: safeDiscountAmount,
      shipping,
      shippingAmount: shipping,
      taxAmount,
      couponCode: appliedCoupon?.code ?? null,
    };
  });

export type VerifyPaymentInput = {
  orderId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
};

export const verifyOnlineOrderPayment = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: VerifyPaymentInput) => ({
    orderId: String(d?.orderId || "").trim(),
    razorpayOrderId: String(d?.razorpayOrderId || "").trim(),
    razorpayPaymentId: String(d?.razorpayPaymentId || "").trim(),
    razorpaySignature: String(d?.razorpaySignature || "").trim(),
  }))
  .handler(async ({ data, context }) => {
    if (
      !data.orderId ||
      !data.razorpayOrderId ||
      !data.razorpayPaymentId ||
      !data.razorpaySignature
    ) {
      throw new Error("Missing required payment verification parameters.");
    }

    const { verifyRazorpayPaymentSignature } = await import("@/lib/razorpay.server");
    const isValid = verifyRazorpayPaymentSignature({
      razorpayOrderId: data.razorpayOrderId,
      razorpayPaymentId: data.razorpayPaymentId,
      razorpaySignature: data.razorpaySignature,
    });

    if (!isValid) {
      console.error("[Orders] Invalid Razorpay signature:", data);
      throw new Error(
        "Payment signature verification failed. Please contact support if your money was debited.",
      );
    }

    await ensureDbSchema();
    const sql = getSql();
    const authCtx = context as any;

    const orderRows = await sql`
      SELECT * FROM orders WHERE id::text = ${data.orderId} LIMIT 1
    `;

    if (!orderRows || orderRows.length === 0) {
      throw new Error("Order not found for verification.");
    }

    const order = orderRows[0];

    // Reconcile order's razorpay_order_id against the incoming verification parameter
    if (order.razorpay_order_id && order.razorpay_order_id !== data.razorpayOrderId) {
      console.error("[Orders] Razorpay Order ID mismatch:", {
        expected: order.razorpay_order_id,
        received: data.razorpayOrderId,
      });
      throw new Error("Payment verification failed: Razorpay order ID mismatch.");
    }

    // IDOR check: verify that the user verifying the payment owns the order (or has matching email for guest checkout)
    const userEmail = String(authCtx.user?.email || "")
      .toLowerCase()
      .trim();
    if (
      order.user_id &&
      String(order.user_id) !== String(authCtx.userId) &&
      (!userEmail ||
        String(order.shipping_email || "")
          .toLowerCase()
          .trim() !== userEmail)
    ) {
      throw new Error("Unauthorized: You do not have permission to verify this order.");
    }

    // Idempotency check: if order is already paid, return early
    if (order.payment_status === "Paid") {
      return {
        ok: true,
        alreadyProcessed: true,
        orderId: String(order.id),
        orderNumber: String(order.order_number),
      };
    }

    // Retrieve order items
    const orderItems = await sql`
      SELECT * FROM order_items WHERE order_id::text = ${data.orderId}
    `;

    // Atomically deduct inventory now that payment is confirmed
    try {
      await deductOrderInventory(
        data.orderId,
        (orderItems as any[]).map((i) => ({
          productId: i.product_id,
          productName: i.product_name,
          quantity: Number(i.quantity || 1),
          selectedSize: i.selected_size,
          selectedColor: i.selected_color,
        })),
        String(authCtx.userId),
      );
    } catch (invErr: any) {
      console.warn("[Orders] Inventory deduction during payment confirmation warning:", invErr);
      // Non-fatal if already deducted
    }

    // Atomically claim coupon slot if coupon was applied (idempotent against webhook race)
    if (order.coupon_id) {
      try {
        await claimCouponSlotIdempotently(sql, {
          couponId: String(order.coupon_id),
          orderId: data.orderId,
          customerId: String(authCtx.userId),
          customerEmail: String(order.shipping_email || ""),
          couponCode: String(order.discount_code || ""),
          discountAmount: Number(order.discount_amount || 0),
          orderAmount: Number(order.total_amount || 0),
        });
      } catch (couponErr) {
        console.warn("[Orders] Coupon usage tracking warning:", couponErr);
      }
    }

    // Update order status to Paid & Confirmed
    await sql`
      UPDATE orders
      SET status = 'Confirmed',
          payment_status = 'Paid',
          payment_method = 'Online Payment (Razorpay)',
          razorpay_payment_id = ${data.razorpayPaymentId},
          razorpay_signature = ${data.razorpaySignature},
          paid_at = NOW(),
          stock_state = 'Deducted',
          updated_at = NOW()
      WHERE id::text = ${data.orderId}
    `;

    // Non-blocking verified online purchase analytics attribution
    try {
      const { runAnalyticsInBackground, emitVerifiedServerPurchaseEvent } = await import(
        "@/lib/visitor-analytics.server"
      );
      const srvMod = await import("@tanstack/react-start/server").catch(() => null);
      const srvReq = typeof srvMod?.getRequest === "function" ? srvMod.getRequest() : null;
      runAnalyticsInBackground(
        emitVerifiedServerPurchaseEvent({
          orderId: String(order.id),
          userId: order.user_id ? String(order.user_id) : null,
          isStaffUser: Boolean((authCtx as any)?.isAdmin),
          totalAmount: Number(order.total_amount || 0),
          currency: "INR",
          paymentMethod: "Online Payment (Razorpay)",
          couponCode: order.discount_code ? String(order.discount_code) : null,
          couponDiscount: Number(order.discount_amount || 0),
          items: (orderItems as any[]).map((i) => ({
            productId: i.product_id,
            productName: i.product_name,
            selectedSize: i.selected_size,
            selectedColor: i.selected_color,
            quantity: Number(i.quantity || 1),
            price: Number(i.price || 0),
          })),
          request: srvReq,
        }),
      );
    } catch {
      /* analytics failures must never interrupt payment verification */
    }

    // Record in payments table
    const paymentRecordId = `pay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await sql`
        INSERT INTO payments (
          id, order_id, customer_id, transaction_id, payment_method, amount, currency,
          status, paid_at, admin_note, created_at, updated_at
        ) VALUES (
          ${paymentRecordId}, ${data.orderId}, ${String(authCtx.userId)}, ${data.razorpayPaymentId},
          'Online Payment (Razorpay)', ${Number(order.total_amount || 0)}, 'INR', 'Paid', NOW(),
          'Verified Razorpay online payment', NOW(), NOW()
        ) ON CONFLICT (id) DO NOTHING;
      `;
    } catch (payErr) {
      console.warn("[Orders] Payment log insertion warning:", payErr);
    }

    // Record Smart Bag Recommendation purchase attribution cleanly
    await recordOrderRecommendationPurchases({
      orderId: String(order.id),
      sqlInstance: sql,
    }).catch(() => {});

    // Clear cart in Neon DB
    await sql`
      INSERT INTO carts (user_id, items, updated_at)
      VALUES (${authCtx.userId}, '[]'::jsonb, NOW())
      ON CONFLICT (user_id) DO UPDATE SET items = '[]'::jsonb, updated_at = NOW();
    `;

    // Automatically generate invoice for the paid online order
    let invoiceNumber: string | null = null;
    try {
      const { getOrCreateInvoiceForOrder } = await import("@/lib/invoice/invoice.server");
      const inv = await getOrCreateInvoiceForOrder(String(order.id));
      invoiceNumber = inv.invoiceNumber;
    } catch (invErr) {
      console.warn("[Invoice] Auto generation warning on verifyOnlineOrderPayment:", invErr);
    }

    // Dispatch customer confirmation, admin order notification, and admin payment confirmation (awaited)
    try {
      await Promise.allSettled([
        sendOrderConfirmation({
          to: String(order.shipping_email),
          orderNumber: String(order.order_number),
          orderId: String(order.id),
          invoiceNumber: invoiceNumber ?? undefined,
          customerName: String(order.shipping_name),
          shippingAddress: String(order.shipping_address),
          items: (orderItems as any[]).map((i) => ({
            name: i.product_name,
            quantity: Number(i.quantity || 1),
            size: i.selected_size ?? null,
            color: i.selected_color ?? null,
            price: Number(i.price || 0).toLocaleString("en-IN"),
          })),
          subtotal: Number(order.subtotal || order.total_amount || 0).toLocaleString("en-IN"),
          discountAmount:
            Number(order.discount_amount || 0) > 0
              ? Number(order.discount_amount).toLocaleString("en-IN")
              : null,
          discountCode: order.discount_code || null,
          shippingCharge: Number(order.shipping_charge || 0).toLocaleString("en-IN"),
          taxAmount:
            Number(order.tax_amount || 0) > 0
              ? Number(order.tax_amount).toLocaleString("en-IN", {
                  minimumFractionDigits: Number.isInteger(Number(order.tax_amount)) ? 0 : 2,
                  maximumFractionDigits: 2,
                })
              : null,
          total: Number(order.total_amount || 0).toLocaleString("en-IN", {
            minimumFractionDigits: Number.isInteger(Number(order.total_amount || 0)) ? 0 : 2,
            maximumFractionDigits: 2,
          }),
          currency: "₹",
          paymentMethod: "Online Payment (Razorpay)",
          paymentStatus: "Paid",
          userId: String(authCtx.userId),
        }),
        sendAdminNewOrderNotification({
          orderNumber: String(order.order_number),
          orderId: String(order.id),
          createdAt: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
          customerName: String(order.shipping_name),
          customerEmail: String(order.shipping_email),
          customerPhone: order.shipping_phone || null,
          shippingAddress: String(order.shipping_address),
          paymentMethod: "Online Payment (Razorpay)",
          paymentStatus: "Paid",
          subtotal: Number(order.subtotal || order.total_amount || 0).toLocaleString("en-IN"),
          discountAmount:
            Number(order.discount_amount || 0) > 0
              ? Number(order.discount_amount).toLocaleString("en-IN")
              : null,
          couponCode: order.discount_code || null,
          shippingCharge: Number(order.shipping_charge || 0).toLocaleString("en-IN"),
          taxAmount:
            Number(order.tax_amount || 0) > 0
              ? Number(order.tax_amount).toLocaleString("en-IN", {
                  minimumFractionDigits: Number.isInteger(Number(order.tax_amount)) ? 0 : 2,
                  maximumFractionDigits: 2,
                })
              : null,
          total: Number(order.total_amount || 0).toLocaleString("en-IN", {
            minimumFractionDigits: Number.isInteger(Number(order.total_amount || 0)) ? 0 : 2,
            maximumFractionDigits: 2,
          }),
          currency: "INR",
          hasCustomDesign: (orderItems as any[]).some((i) => !!i.design_submission_id),
          items: (orderItems as any[]).map((i) => ({
            name: i.product_name,
            quantity: Number(i.quantity || 1),
            size: i.selected_size || null,
            color: i.selected_color || null,
            price: Number(i.price || 0).toLocaleString("en-IN"),
            subtotal: Number(i.subtotal || 0).toLocaleString("en-IN"),
            isCustomDesign: !!i.design_submission_id,
          })),
        }),
        sendAdminPaymentEventNotification({
          orderNumber: String(order.order_number),
          orderId: String(order.id),
          customerName: String(order.shipping_name),
          customerEmail: String(order.shipping_email),
          amount: Number(order.total_amount || 0).toLocaleString("en-IN"),
          currency: "₹",
          paymentMethod: "Online Payment (Razorpay)",
          transactionId: data.razorpayPaymentId || null,
          status: "success",
        }),
      ]);
    } catch (err) {
      console.warn("[Order Service] Online payment emails notice:", err);
    }

    invalidateAdminDashboardCache();
    invalidateCatalogCache();
    invalidateRecommendationCache();

    return {
      ok: true,
      orderId: String(order.id),
      orderNumber: String(order.order_number),
      invoiceNumber: invoiceNumber ?? undefined,
      total: Number(order.total_amount || 0),
    };
  });

export const recordPaymentFailure = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { orderId: string; reason?: string }) => ({
    orderId: String(d?.orderId || "").trim(),
    reason: d?.reason ? String(d.reason).slice(0, 300) : "Customer payment dismissed or failed",
  }))
  .handler(async ({ data }) => {
    await ensureDbSchema();
    const sql = getSql();
    try {
      await sql`
        UPDATE orders
        SET payment_status = 'Failed',
            admin_notes = COALESCE(admin_notes || ' | ', '') || ${data.reason},
            updated_at = NOW()
        WHERE id::text = ${data.orderId}
          AND payment_status = 'Pending'
      `;

      // Notify administrator of failed payment event
      try {
        const orderRows = await sql`
          SELECT id, order_number, shipping_name, shipping_email, total_amount, currency
          FROM orders WHERE id::text = ${data.orderId} LIMIT 1
        `;
        if (orderRows.length > 0) {
          const ord = orderRows[0];
          await sendAdminPaymentEventNotification({
            orderNumber: String(ord.order_number || ord.id),
            orderId: String(ord.id),
            customerName: String(ord.shipping_name || "Customer"),
            customerEmail: String(ord.shipping_email || ""),
            amount: Number(ord.total_amount || 0).toLocaleString("en-IN"),
            currency: String(ord.currency || "₹"),
            paymentMethod: "Online Payment (Razorpay)",
            status: "failed",
            failureReason: data.reason,
          });
        }
      } catch (adminNoticeErr) {
        console.warn("[Orders] Payment failure admin notification warning:", adminNoticeErr);
      }

      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.message };
    }
  });

export const cancelMyOrder = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { orderId: string; reason?: string }) => ({
    orderId: String(d.orderId),
    reason: d.reason ? String(d.reason).slice(0, 200) : "Cancelled by customer",
  }))
  .handler(async ({ data, context }) => {
    await ensureDbSchema();
    const sql = getSql();
    const authCtx = context as any;
    const userEmail = String(authCtx.user?.email || "")
      .toLowerCase()
      .trim();
    const rows = await sql`
      SELECT id, user_id, status, order_number FROM orders
      WHERE id::text = ${data.orderId}
        AND (user_id::text = ${String(authCtx.userId)}
          OR (user_id IS NULL AND LOWER(shipping_email) = ${userEmail})
          OR user_id::text = ${userEmail})
      LIMIT 1
    `;
    if (rows.length === 0)
      throw new Error("Order not found or you are not authorized to cancel it");
    if (["Shipped", "Delivered", "Cancelled", "Returned"].includes(rows[0].status)) {
      throw new Error(
        `Order cannot be cancelled because it is already ${rows[0].status.toLowerCase()}`,
      );
    }
    const res = await restoreOrderInventory(data.orderId, data.reason, authCtx.userId);

    // Send customer cancellation confirmation
    try {
      const emailRows = await sql`
        SELECT id, order_number, shipping_email, shipping_name, total_amount, payment_status
        FROM orders WHERE id::text = ${data.orderId} LIMIT 1
      `;
      if (emailRows.length > 0) {
        const o = emailRows[0];
        if (o.shipping_email) {
          await sendOrderCancelled({
            to: String(o.shipping_email),
            orderNumber: String(o.order_number || o.id),
            orderId: String(o.id),
            customerName: String(o.shipping_name || "Customer"),
            reason: data.reason,
            refundNote: o.payment_status === "Paid" ? "Your payment refund will be initiated within 24-48 business hours." : null,
            userId: authCtx.userId ? String(authCtx.userId) : null,
          });
        }
      }
    } catch (cancelEmailErr) {
      console.warn("[Orders] Cancellation email notice:", cancelEmailErr);
    }

    invalidateAdminDashboardCache();
    invalidateCatalogCache();

    return { ok: true, restored: res.restoredCount, alreadyRestored: res.alreadyRestored };
  });
