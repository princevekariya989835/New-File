import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth-middleware";
import { assertAdmin, logAudit } from "@/lib/admin-utils";
import { ensureDbSchema, getSql } from "@/lib/db";
import { invalidateCatalogCache } from "@/lib/catalog";
import { computeBundlePricing, type BundleRuleInput } from "@/lib/promotions";

export interface BundleProductSummary {
  id: string;
  handle: string;
  slug: string;
  title: string;
  price: number;
  mrp: number | null;
  imageUrl: string;
  images: string[];
  category: string | null;
  fit?: string | null;
  sizes: string[];
  colors: string[];
  sizeStock: Record<string, number>;
  stockQuantity: number;
  isActive: boolean;
}

export interface ProductBundlePublic {
  id: string;
  title: string;
  topProductId: string;
  bottomProductId: string;
  discountType: "percentage" | "fixed_price";
  discountValue: number;
  coverImageUrl: string | null;
  isActive: boolean;
  featuredOnHome: boolean;
  displayOrder: number;
  originalCombinedPrice: number;
  finalBundlePrice: number;
  savingsAmount: number;
  savingsPercentage: number;
  topProduct: BundleProductSummary;
  bottomProduct: BundleProductSummary;
}

let _bundlesCache: { data: ProductBundlePublic[]; timestamp: number } | null = null;
const BUNDLES_CACHE_TTL = 30_000;

export function invalidateBundlesCache() {
  _bundlesCache = null;
}

function parseJsonArray(val: unknown, fallback: string[]): string[] {
  if (Array.isArray(val)) return val.map(String).filter(Boolean);
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch {
      /* ignore */
    }
  }
  return fallback;
}

function resolveProductSummary(p: any, sizeStockMap: Record<string, number>): BundleProductSummary {
  const imgs = parseJsonArray(p.images, ["/placeholder-tee.jpg"]).map((img, idx) =>
    img.startsWith("data:image/")
      ? `/api/public/product-image?id=${encodeURIComponent(p.id)}&idx=${idx}`
      : img,
  );
  const cat = p.category ? String(p.category) : null;
  const isDenim =
    String(cat || "").toLowerCase().trim() === "denim" ||
    String(p.collection || "").toLowerCase().trim() === "denim";
  const defaultSizes = isDenim ? ["28", "30", "32", "34", "36"] : ["S", "M", "L", "XL", "XXL"];
  const sizes = parseJsonArray(p.sizes, defaultSizes);
  const colors = parseJsonArray(p.colors, ["Black"]);

  return {
    id: String(p.id),
    handle: String(p.slug || p.id),
    slug: String(p.slug || p.id),
    title: String(p.name || "Product"),
    price: Number(p.price || 0),
    mrp: p.mrp != null ? Number(p.mrp) : p.compare_at_price != null ? Number(p.compare_at_price) : null,
    imageUrl: imgs[0] || "/placeholder-tee.jpg",
    images: imgs,
    category: cat,
    fit: p.fit ? String(p.fit) : null,
    sizes: sizes.length > 0 ? sizes : defaultSizes,
    colors: colors.length > 0 ? colors : ["Black"],
    sizeStock: sizeStockMap,
    stockQuantity: Number(p.stock_quantity || 0),
    isActive:
      p.is_active === 1 || p.is_active === true || p.is_active === "1" || p.is_active === "true",
  };
}

async function hydrateBundleRows(rows: any[], onlyActiveProducts: boolean): Promise<ProductBundlePublic[]> {
  if (!rows || rows.length === 0) return [];
  const sql = getSql();

  const productIds = Array.from(
    new Set(
      rows
        .flatMap((r) => [String(r.top_product_id || ""), String(r.bottom_product_id || "")])
        .filter(Boolean),
    ),
  );
  if (productIds.length === 0) return [];

  let prodRows: any[] = [];
  try {
    prodRows = await sql`
      SELECT id, name, slug, price, mrp, compare_at_price, images, category, collection, fit, sizes, colors, stock_quantity, is_active
      FROM products
      WHERE id IN (${productIds}) OR slug IN (${productIds})
    `;
  } catch {
    prodRows = await sql`
      SELECT id, name, slug, price, mrp, compare_at_price, images, category, collection, sizes, colors, stock_quantity, is_active
      FROM products
    `.catch(() => []);
  }

  let variantRows: any[] = [];
  try {
    variantRows = await sql`
      SELECT product_id, size, stock_quantity, reserved_stock
      FROM product_variants
      WHERE product_id IN (${productIds})
    `;
  } catch {
    variantRows = [];
  }

  const sizeStockByProd = new Map<string, Record<string, number>>();
  for (const v of variantRows || []) {
    const pid = String(v.product_id);
    if (!sizeStockByProd.has(pid)) sizeStockByProd.set(pid, {});
    const sz = String(v.size || "").trim();
    if (sz) {
      const avail = Math.max(0, Number(v.stock_quantity || 0) - Number(v.reserved_stock || 0));
      sizeStockByProd.get(pid)![sz] = Math.max(sizeStockByProd.get(pid)![sz] || 0, avail);
    }
  }

  const prodById = new Map<string, any>();
  for (const p of prodRows || []) {
    prodById.set(String(p.id), p);
    if (p.slug) prodById.set(String(p.slug), p);
  }

  const bundles: ProductBundlePublic[] = [];
  for (const row of rows) {
    const rawTop = prodById.get(String(row.top_product_id));
    const rawBottom = prodById.get(String(row.bottom_product_id));
    if (!rawTop || !rawBottom) continue;

    const topProduct = resolveProductSummary(rawTop, sizeStockByProd.get(String(rawTop.id)) || {});
    const bottomProduct = resolveProductSummary(rawBottom, sizeStockByProd.get(String(rawBottom.id)) || {});

    if (onlyActiveProducts && (!topProduct.isActive || !bottomProduct.isActive)) {
      continue;
    }

    const discountType =
      String(row.discount_type || "percentage").toLowerCase().trim() === "fixed_price"
        ? "fixed_price"
        : "percentage";
    const discountValue = Number(row.discount_value ?? 15);
    const pricing = computeBundlePricing(
      topProduct.price,
      bottomProduct.price,
      discountType,
      discountValue,
    );

    bundles.push({
      id: String(row.id),
      title: String(row.title || "Bundle Fit"),
      topProductId: topProduct.id,
      bottomProductId: bottomProduct.id,
      discountType,
      discountValue,
      coverImageUrl: row.cover_image_url ? String(row.cover_image_url) : null,
      isActive:
        row.is_active === 1 || row.is_active === true || row.is_active === "1" || row.is_active === "true",
      featuredOnHome:
        row.featured_on_home === 1 ||
        row.featured_on_home === true ||
        row.featured_on_home === "1" ||
        row.featured_on_home === "true",
      displayOrder: Number(row.display_order || 0),
      originalCombinedPrice: pricing.combinedPrice,
      finalBundlePrice: pricing.finalPrice,
      savingsAmount: pricing.discountAmount,
      savingsPercentage: pricing.savingsPct,
      topProduct,
      bottomProduct,
    });
  }

  return bundles;
}

/**
 * Direct server helper used by public queries and authoritative order calculation.
 */
export async function getActiveBundlesDirect(): Promise<ProductBundlePublic[]> {
  if (_bundlesCache && Date.now() - _bundlesCache.timestamp < BUNDLES_CACHE_TTL) {
    return _bundlesCache.data;
  }

  await ensureDbSchema();
  const sql = getSql();

  try {
    const rows = await sql`
      SELECT id, title, top_product_id, bottom_product_id, discount_type, discount_value, cover_image_url, is_active, featured_on_home, display_order
      FROM product_bundles
      WHERE is_active = 1 OR is_active = true
      ORDER BY display_order ASC, created_at DESC
    `;
    const hydrated = await hydrateBundleRows(rows || [], true);
    _bundlesCache = { data: hydrated, timestamp: Date.now() };
    return hydrated;
  } catch (err) {
    console.warn("[getActiveBundlesDirect] Error:", err);
    return [];
  }
}

export async function getActiveBundleRulesForServer(): Promise<BundleRuleInput[]> {
  const list = await getActiveBundlesDirect();
  return list.map((b) => ({
    id: b.id,
    title: b.title,
    topProductId: b.topProductId,
    topProductHandle: b.topProduct.handle,
    bottomProductId: b.bottomProductId,
    bottomProductHandle: b.bottomProduct.handle,
    discountType: b.discountType,
    discountValue: b.discountValue,
  }));
}

export const getPublicBundles = createServerFn({ method: "GET" }).handler(
  async (): Promise<ProductBundlePublic[]> => {
    return getActiveBundlesDirect();
  },
);

export const getHomeFeaturedBundles = createServerFn({ method: "GET" }).handler(
  async (): Promise<ProductBundlePublic[]> => {
    const all = await getActiveBundlesDirect();
    return all.filter((b) => b.isActive && b.featuredOnHome);
  },
);

export const getBundlesForProduct = createServerFn({ method: "POST" })
  .inputValidator((d: { productId: string; handle?: string }) => ({
    productId: String(d?.productId || "").trim(),
    handle: d?.handle ? String(d.handle).trim() : undefined,
  }))
  .handler(async ({ data }): Promise<ProductBundlePublic[]> => {
    if (!data.productId) return [];
    const all = await getActiveBundlesDirect();
    const pidLower = data.productId.toLowerCase();
    const handleLower = (data.handle || "").toLowerCase();
    return all.filter(
      (b) =>
        b.topProductId.toLowerCase() === pidLower ||
        (handleLower !== "" && b.topProduct.handle.toLowerCase() === handleLower),
    );
  });

// =========================================================================
// ADMIN BUNDLE MANAGEMENT ENDPOINTS
// =========================================================================

export const adminListBundles = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<ProductBundlePublic[]> => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();

    try {
      const rows = await sql`
        SELECT id, title, top_product_id, bottom_product_id, discount_type, discount_value, cover_image_url, is_active, featured_on_home, display_order
        FROM product_bundles
        ORDER BY display_order ASC, created_at DESC
      `;
      return hydrateBundleRows(rows || [], false);
    } catch (err) {
      console.error("[adminListBundles] Error:", err);
      return [];
    }
  });

export type BundleUpsertInput = {
  id?: string;
  title: string;
  topProductId: string;
  bottomProductId: string;
  discountType: "percentage" | "fixed_price";
  discountValue: number;
  coverImageUrl?: string | null;
  isActive?: boolean;
  featuredOnHome?: boolean;
  displayOrder?: number;
};

function sanitizeBundleInput(d: BundleUpsertInput) {
  const title = String(d?.title || "").trim();
  if (!title) throw new Error("Bundle title is required");
  if (title.length > 200) throw new Error("Bundle title is too long (max 200 chars)");

  const topProductId = String(d?.topProductId || "").trim();
  const bottomProductId = String(d?.bottomProductId || "").trim();
  if (!topProductId) throw new Error("Please select a Top / Tee product");
  if (!bottomProductId) throw new Error("Please select a Bottom / Denim product");
  if (topProductId === bottomProductId) {
    throw new Error("Top and Bottom products cannot be the same product");
  }

  const discountType =
    d?.discountType === "fixed_price" ? ("fixed_price" as const) : ("percentage" as const);
  const rawVal = Number(d?.discountValue);
  if (!Number.isFinite(rawVal) || rawVal < 0) {
    throw new Error("Discount value must be a valid non-negative number");
  }
  if (discountType === "percentage" && (rawVal < 1 || rawVal > 95)) {
    throw new Error("Percentage discount must be between 1% and 95%");
  }

  const coverImageUrl = d?.coverImageUrl ? String(d.coverImageUrl).trim() : null;
  return {
    title,
    topProductId,
    bottomProductId,
    discountType,
    discountValue: rawVal,
    coverImageUrl: coverImageUrl || null,
    isActive: d?.isActive !== false ? 1 : 0,
    featuredOnHome: d?.featuredOnHome !== false ? 1 : 0,
    displayOrder: Number.isFinite(Number(d?.displayOrder)) ? Number(d.displayOrder) : 0,
  };
}

export const adminCreateBundle = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: BundleUpsertInput) => sanitizeBundleInput(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();

    const bundleId = `bnd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    await sql`
      INSERT INTO product_bundles (
        id, title, top_product_id, bottom_product_id, discount_type, discount_value, cover_image_url, is_active, featured_on_home, display_order
      ) VALUES (
        ${bundleId}, ${data.title}, ${data.topProductId}, ${data.bottomProductId},
        ${data.discountType}, ${data.discountValue}, ${data.coverImageUrl},
        ${data.isActive}, ${data.featuredOnHome}, ${data.displayOrder}
      )
    `;

    invalidateBundlesCache();
    invalidateCatalogCache();
    await logAudit(context as any, "bundle.create", "product_bundle", bundleId, {
      title: data.title,
    });

    return { ok: true, id: bundleId };
  });

export const adminUpdateBundle = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: BundleUpsertInput & { id: string }) => {
    const id = String(d?.id || "").trim();
    if (!id) throw new Error("Bundle ID is required");
    return { id, ...sanitizeBundleInput(d) };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();

    await sql`
      UPDATE product_bundles
      SET title = ${data.title},
          top_product_id = ${data.topProductId},
          bottom_product_id = ${data.bottomProductId},
          discount_type = ${data.discountType},
          discount_value = ${data.discountValue},
          cover_image_url = ${data.coverImageUrl},
          is_active = ${data.isActive},
          featured_on_home = ${data.featuredOnHome},
          display_order = ${data.displayOrder},
          updated_at = NOW()
      WHERE id = ${data.id}
    `;

    invalidateBundlesCache();
    invalidateCatalogCache();
    await logAudit(context as any, "bundle.update", "product_bundle", data.id, {
      title: data.title,
    });

    return { ok: true, id: data.id };
  });

export const adminToggleBundle = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { id: string; isActive?: boolean; featuredOnHome?: boolean }) => ({
    id: String(d?.id || "").trim(),
    isActive: d?.isActive !== undefined ? Boolean(d.isActive) : undefined,
    featuredOnHome: d?.featuredOnHome !== undefined ? Boolean(d.featuredOnHome) : undefined,
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();

    if (data.isActive !== undefined && data.featuredOnHome !== undefined) {
      await sql`
        UPDATE product_bundles
        SET is_active = ${data.isActive ? 1 : 0},
            featured_on_home = ${data.featuredOnHome ? 1 : 0},
            updated_at = NOW()
        WHERE id = ${data.id}
      `;
    } else if (data.isActive !== undefined) {
      await sql`
        UPDATE product_bundles
        SET is_active = ${data.isActive ? 1 : 0}, updated_at = NOW()
        WHERE id = ${data.id}
      `;
    } else if (data.featuredOnHome !== undefined) {
      await sql`
        UPDATE product_bundles
        SET featured_on_home = ${data.featuredOnHome ? 1 : 0}, updated_at = NOW()
        WHERE id = ${data.id}
      `;
    }

    invalidateBundlesCache();
    invalidateCatalogCache();
    return { ok: true };
  });

export const adminDeleteBundle = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { id: string }) => ({
    id: String(d?.id || "").trim(),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any);
    await ensureDbSchema();
    const sql = getSql();

    await sql`DELETE FROM product_bundles WHERE id = ${data.id}`;
    invalidateBundlesCache();
    invalidateCatalogCache();
    await logAudit(context as any, "bundle.delete", "product_bundle", data.id, {});
    return { ok: true };
  });
