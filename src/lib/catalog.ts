import { getSql } from "@/lib/db";
import { createServerFn } from "@tanstack/react-start";
import { logServerSyncEvent } from "@/lib/server-logger";
import {
  FALLBACK_PRODUCTS,
  OVERSIZED_TEE_SIZE_CHART,
  STANDARD_TEE_SIZE_CHART,
  getSleeveMeasurement,
  isLegacyStandardOversizedMeasurements,
  isOversizedTeeProduct,
  resolveProductSizeMeasurements,
  sortGarmentMeasurements,
  type ProductRow,
  type VariantRow,
  type ProductHighlightRow,
  type ProductSpecificationRow,
  type ProductOfferRow,
  type GarmentMeasurement,
  type ManufacturingInfo,
  type ProductColorVariant,
} from "./fallback-products";

export {
  FALLBACK_PRODUCTS,
  OVERSIZED_TEE_SIZE_CHART,
  STANDARD_TEE_SIZE_CHART,
  getSleeveMeasurement,
  isLegacyStandardOversizedMeasurements,
  isOversizedTeeProduct,
  resolveProductSizeMeasurements,
  sortGarmentMeasurements,
  type ProductRow,
  type VariantRow,
  type ProductHighlightRow,
  type ProductSpecificationRow,
  type ProductOfferRow,
  type GarmentMeasurement,
  type ManufacturingInfo,
  type ProductColorVariant,
};

export interface CatalogImage {
  url: string;
  altText: string | null;
}

export interface CatalogVariant {
  id: string;
  /** Database id of the product_variants row, when the product has variants. */
  variantRowId: string | null;
  /** Units a customer can still buy right now. */
  available: number;
  title: string;
  price: { amount: string; currencyCode: string };
  availableForSale: boolean;
  selectedOptions: Array<{ name: string; value: string }>;
  image?: CatalogImage | null;
  images?: CatalogImage[];
  color?: string | null;
  size?: string | null;
  sku?: string | null;
}

export interface ProductHighlight {
  id: string;
  productId: string;
  imageUrl: string;
  title: string | null;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
}

export interface ProductSpecification {
  id: string;
  productId: string;
  label: string;
  value: string;
  displayOrder: number;
  isActive: boolean;
}

export interface ProductOffer {
  id: string;
  productId?: string;
  title: string;
  description: string | null;
  discountType: "percentage" | "fixed_amount" | "buy_x_get_y" | "flat_price" | "coupon";
  discountValue: number;
  promoCode?: string | null;
  minimumQuantity: number;
  maximumQuantity?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  isActive: boolean;
  displayOrder: number;
  termsAndConditions: string | null;
  computedLowPrice?: number;
}

export interface CatalogProductNode {
  id: string;
  productId: string;
  sku?: string | null;
  title: string;
  description: string;
  detailsHtml?: string | null;
  department?: "men" | "women" | "unisex";
  productionType?: "dtf" | "embroidery";
  subcategory?: string | null;
  collection?: string | null;
  fit?: string | null;
  isFeatured?: boolean;
  isBestSeller?: boolean;
  isLimitedEdition?: boolean;
  highlights?: ProductHighlight[];
  specifications?: ProductSpecification[];
  offers?: ProductOffer[];
  features?: string[];
  careInstructions?: string[];
  manufacturingInfo?: ManufacturingInfo | null;
  sizeMeasurements?: GarmentMeasurement[];
  colorVariants?: ProductColorVariant[];
  mrp?: number | null;
  discountAmount?: number | null;
  discountPercentage?: number | null;
  isTaxInclusive?: boolean;
  handle: string;
  tags: string[];
  productType: string;
  stock: number;
  /** Units still purchasable across all variants. */
  available: number;
  priceRange: { minVariantPrice: { amount: string; currencyCode: string } };
  images: { edges: Array<{ node: CatalogImage }> };
  variants: { edges: Array<{ node: CatalogVariant }> };
  options: Array<{ name: string; values: string[] }>;
  frontShowcaseImage?: string | null;
  backShowcaseImage?: string | null;
  frontShowcaseTitle?: string | null;
  frontShowcaseSubtitle?: string | null;
  backShowcaseTitle?: string | null;
  backShowcaseSubtitle?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface CatalogProduct {
  node: CatalogProductNode;
}

/** Stable variant key encoding product + chosen size/colour. */
export function makeVariantId(productId: string, size: string | null, color: string | null) {
  return [productId, size ?? "", color ?? ""].join("|");
}

export function parseVariantId(variantId: string) {
  const [productId, size, color] = variantId.split("|");
  return {
    productId: productId ?? null,
    size: size || null,
    color: color || null,
  };
}

/** Maps a database row into the shape the storefront UI renders. */
export function toCatalogProduct(row: ProductRow, isListing = false): CatalogProduct {
  const currency = row.currency || "INR";
  const price = { amount: String(row.price), currencyCode: currency };
  const rows = row.product_variants ?? [];

  const byKey = new Map<string, VariantRow>();
  for (const v of rows) {
    const s = (v.size ?? "").trim().toLowerCase();
    const c = (v.color ?? "").trim().toLowerCase();
    byKey.set(`${s}|${c}`, v);
    if (s && !c) byKey.set(`${s}|`, v);
    if (!s && c) byKey.set(`|${c}`, v);
    if (s) byKey.set(`${s}`, v);
  }

  const isDenimRow =
    String(row.category || "").toLowerCase().trim() === "denim" ||
    String(row.collection || "").toLowerCase().trim() === "denim";
  const DEFAULT_SIZES = isDenimRow
    ? ["28", "30", "32", "34", "36"]
    : ["S", "M", "L", "XL", "XXL"];
  const rawSizes = row.sizes?.length ? row.sizes : DEFAULT_SIZES;
  const sizes = rawSizes.filter(Boolean);

  // Optimize images: map base64 data URLs to binary streaming endpoint /api/public/product-image
  const rawImages = row.images && row.images.length > 0 ? row.images : ["/placeholder-tee.jpg"];
  const sourceImages = isListing ? [rawImages[0]] : rawImages;
  const vHash = (row as any).updated_at ? new Date((row as any).updated_at).getTime() : 1;
  const optimizedImages = sourceImages.map((img, idx) => {
    if (typeof img === "string" && img.startsWith("data:image/")) {
      return `/api/public/product-image?id=${encodeURIComponent(row.id)}&idx=${idx}&v=${vHash}`;
    }
    return img || "/placeholder-tee.jpg";
  });

  const rawColorVariants: any[] = Array.isArray(row.color_variants)
    ? row.color_variants
    : typeof (row as any).color_variants === "string"
      ? (() => { try { return JSON.parse((row as any).color_variants); } catch { return []; } })()
      : [];

  const colorVariants: ProductColorVariant[] = rawColorVariants.map((cv, cvIdx) => {
    const rawList: string[] = Array.isArray(cv.images) && cv.images.length > 0
      ? cv.images
      : (cv.imageUrl ? [cv.imageUrl] : []);

    const optimizedCvImages = rawList.map((img, imgIdx) => {
      if (typeof img === "string" && img.startsWith("data:image/")) {
        return `/api/public/product-image?id=${encodeURIComponent(row.id)}&color=${encodeURIComponent(cv.name)}&idx=${imgIdx}&v=${vHash}`;
      }
      return img || "/placeholder-tee.jpg";
    });

    return {
      id: cv.id || `cv_${cvIdx}`,
      name: cv.name,
      hex: cv.hex || undefined,
      images: optimizedCvImages,
      imageUrl: optimizedCvImages[0] || "",
    };
  });

  const effectiveColors = Array.from(
    new Set([
      ...(row.colors ?? []).filter(Boolean),
      ...colorVariants.map((cv) => cv.name).filter(Boolean),
    ]),
  );
  const colors = effectiveColors.length ? effectiveColors : [null];

  const variants: CatalogVariant[] = [];
  for (const color of colors) {
    for (const size of sizes) {
      const s = (size ?? "").trim().toLowerCase();
      const c = (color ?? "").trim().toLowerCase();
      let match = byKey.get(`${s}|${c}`);
      if (!match && s) match = byKey.get(`${s}|`) || byKey.get(s);
      if (!match && c) match = byKey.get(`|${c}`);

      // Products without variant rows or unmatched rows fall back to product-level stock.
      const available = match
        ? Math.max(0, (match.stock_quantity ?? 0) - (match.reserved_stock ?? 0))
        : rows.length === 0
          ? Math.max(0, row.stock_quantity ?? 0)
          : 0;

      // Derive variant-specific images according to color
      const variantColor = color || match?.color || null;
      let variantImages: CatalogImage[] = [];

      // Check if this variant color matches an uploaded color variant
      const matchedCv = variantColor
        ? colorVariants.find((cv) => cv.name.toLowerCase().trim() === variantColor.toLowerCase().trim())
        : null;

      if (matchedCv && matchedCv.images && matchedCv.images.length > 0) {
        variantImages = matchedCv.images.map((url, i) => ({
          url,
          altText: `${row.name} - ${variantColor} (${i + 1})`,
        }));
      } else if (matchedCv?.imageUrl) {
        variantImages = [{ url: matchedCv.imageUrl, altText: `${row.name} - ${variantColor}` }];
      } else if (match?.image_url && optimizedImages.includes(match.image_url)) {
        const remaining = optimizedImages.filter((u) => u !== match.image_url);
        variantImages = [
          { url: match.image_url, altText: `${row.name} - ${variantColor}` },
          ...remaining.map((url) => ({ url, altText: row.name })),
        ];
      }

      if (variantImages.length === 0) {
        variantImages = optimizedImages.map((url) => ({ url, altText: row.name }));
      }

      variants.push({
        id: makeVariantId(row.id, size, color),
        variantRowId: match?.id ?? null,
        available,
        title: [size, color].filter(Boolean).join(" / ") || "Default",
        price,
        availableForSale: row.is_active && available > 0,
        selectedOptions: [
          ...(size ? [{ name: "Size", value: size }] : []),
          ...(color ? [{ name: "Color", value: color }] : []),
        ],
        image: isListing ? null : (variantImages[0] ?? null),
        // Avoid duplicating full image arrays across every Size x Color permutation;
        // ProductGallery resolves from colorVariants / product.images.edges, and only
        // uses variant.images if a specific variant row carries unique image overrides.
        images: isListing
          ? undefined
          : matchedCv || (match?.image_url && variantImages[0]?.url !== optimizedImages[0])
            ? variantImages.slice(0, 1)
            : undefined,
        color: variantColor,
        size: size || match?.size || null,
        sku: match?.sku ?? null,
      });
    }
  }

  // Failsafe: If all individual variants resulted in 0 available, but the product table itself has stock > 0,
  // distribute the product stock across the variants so the customer can select and buy.
  let available = variants.reduce((s, v) => s + v.available, 0);
  if (available === 0 && (row.stock_quantity ?? 0) > 0 && variants.length > 0) {
    const totalQty = Math.max(0, row.stock_quantity);
    const base = Math.floor(totalQty / variants.length);
    const rem = totalQty % variants.length;
    variants.forEach((v, idx) => {
      v.available = base + (idx < rem ? 1 : 0);
      v.availableForSale = row.is_active && v.available > 0;
    });
    available = totalQty;
  }

  const options = [
    { name: "Size", values: sizes },
    ...(effectiveColors.length ? [{ name: "Color", values: effectiveColors }] : []),
  ];

  const rawHighlights = isListing ? [] : (row.highlights ?? []);
  const highlights: ProductHighlight[] = rawHighlights.map((h, idx) => {
    let imgUrl = h.image_url;
    if (typeof imgUrl === "string" && imgUrl.startsWith("data:image/")) {
      imgUrl = `/api/public/product-image?id=${encodeURIComponent(row.id)}&type=highlight&idx=${idx}&v=${vHash}`;
    }
    return {
      id: String(h.id),
      productId: String(h.product_id || row.id),
      imageUrl: imgUrl || "/placeholder-tee.jpg",
      title: h.title ?? null,
      description: h.description ?? null,
      displayOrder: Number(h.display_order ?? 0),
      isActive: h.is_active !== false,
    };
  });

  const rawSpecs = isListing ? [] : (row.specifications ?? []);
  const specifications: ProductSpecification[] = rawSpecs.map((s) => ({
    id: String(s.id),
    productId: String(s.product_id || row.id),
    label: String(s.label),
    value: String(s.value),
    displayOrder: Number(s.display_order ?? 0),
    isActive: s.is_active !== false,
  }));

  const sellingPrice = Number(row.price || 0);
  const mrp = Number(row.mrp || row.compare_at_price || 0) || null;
  const discountAmount = mrp && mrp > sellingPrice ? mrp - sellingPrice : null;
  const discountPercentage = mrp && mrp > sellingPrice ? Math.round((discountAmount! / mrp) * 100) : null;
  const isTaxInclusive = row.is_tax_inclusive !== false;

  const rawOffers = isListing ? [] : (row.offers ?? []);
  const now = new Date();
  const offers: ProductOffer[] = rawOffers
    .filter((o: any) => {
      const active = o.isActive !== false && o.is_active !== false && o.is_active !== 0 && o.is_active !== "0";
      if (!active) return false;
      const sDate = o.startDate || o.start_date;
      if (sDate && new Date(sDate).getTime() > now.getTime()) return false;
      const eDate = o.endDate || o.end_date;
      if (eDate && new Date(eDate).getTime() < now.getTime()) return false;
      return true;
    })
    .map((o: any) => ({
      id: String(o.id),
      productId: String(o.productId || o.product_id || row.id),
      title: String(o.title),
      description: o.description ?? null,
      discountType: o.discountType || o.discount_type || "percentage",
      discountValue: Number(o.discountValue ?? o.discount_value ?? 0),
      promoCode: o.promoCode || o.promo_code || null,
      minimumQuantity: Number(o.minimumQuantity ?? o.minimum_quantity ?? 1),
      maximumQuantity: o.maximumQuantity ?? o.maximum_quantity ?? null,
      startDate: o.startDate || o.start_date || null,
      endDate: o.endDate || o.end_date || null,
      isActive: true,
      displayOrder: Number(o.displayOrder ?? o.display_order ?? 0),
      termsAndConditions: o.termsAndConditions || o.terms_and_conditions || null,
    }))
    .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));

  const features = isListing ? undefined : (Array.isArray(row.features) ? row.features.filter(Boolean) : []);
  const careInstructions = isListing ? undefined : (Array.isArray(row.care_instructions) ? row.care_instructions.filter(Boolean) : []);
  const manufacturingInfo = isListing ? undefined : (row.manufacturing_info || null);
  const sizeMeasurements = isListing
    ? undefined
    : resolveProductSizeMeasurements(
        {
          category: row.category,
          subcategory: row.subcategory,
          collection: row.collection,
          fit: row.fit,
          name: row.name,
          tags: row.tags,
          specifications,
        },
        row.size_measurements,
      );

  const rawName = String(row.name || "").trim();
  const isNumericSkuName = /^\d{6,}$/.test(rawName);
  let resolvedTitle = rawName;
  let productSku: string | null = (row as any).sku || rows.find((r) => r.sku)?.sku || null;

  if (isNumericSkuName) {
    if (!productSku) {
      productSku = rawName;
    }
    // Check variant colors first to avoid assigning mismatched colors (e.g. Black to a Maroon shirt)
    const primaryColor = colors.find(Boolean) || rows.find((r) => r.color)?.color || null;
    const colorLower = (primaryColor || "").toLowerCase().trim();

    // Check fallback products for matching item by exact slug/id first, or matching category AND color
    const matchingFallback = FALLBACK_PRODUCTS.find(
      (f) =>
        f.id === row.id ||
        f.slug === row.slug ||
        (colorLower && f.colors?.some((c) => c.toLowerCase() === colorLower)) ||
        (Array.isArray(f.tags) && Array.isArray(row.tags) && f.tags.some((t) => row.tags.includes(t))),
    );
    if (matchingFallback?.name) {
      resolvedTitle = matchingFallback.name;
    } else if (primaryColor) {
      resolvedTitle = `RIOTOUS ${primaryColor} Oversized T-Shirt`;
    } else if (row.tags && row.tags.length > 0 && !["Featured", "Trending"].includes(row.tags[0])) {
      resolvedTitle = `RIOTOUS ${row.tags[0]} Oversized T-Shirt`;
    } else if (row.category) {
      resolvedTitle = `RIOTOUS ${row.category.replace(/s$/, "")}`;
    } else {
      resolvedTitle = `RIOTOUS Oversized Streetwear T-Shirt`;
    }
  } else if (!productSku) {
    const slugParts = (row.slug || "").split("-");
    if (/^\d{6,}$/.test(slugParts[0])) {
      productSku = slugParts[0];
    } else if (rows.find((r) => r.sku)?.sku) {
      productSku = rows.find((r) => r.sku)?.sku || null;
    } else if (row.id) {
      productSku = row.id.startsWith("prod_") ? row.id.slice(5, 15).toUpperCase() : row.id;
    }
  }

  return {
    node: {
      id: row.id,
      productId: row.id,
      sku: productSku,
      title: resolvedTitle,
      description: isListing ? "" : (row.description ?? ""),
      detailsHtml: isListing ? null : (row.details_html ?? null),
      highlights: isListing ? undefined : highlights,
      specifications: isListing ? undefined : specifications,
      offers: isListing ? undefined : offers,
      features,
      careInstructions,
      manufacturingInfo,
      sizeMeasurements,
      mrp,
      discountAmount,
      discountPercentage,
      isTaxInclusive,
      department: (row.department as "men" | "women" | "unisex") || "men",
      productionType: (row.production_type as "dtf" | "embroidery") || "dtf",
      subcategory: row.subcategory ?? null,
      collection: row.collection ?? null,
      fit: row.fit || (row as any).fit || null,
      isFeatured: Boolean(row.is_featured),
      isBestSeller: Boolean(
        row.is_best_seller === 1 ||
          row.is_best_seller === true ||
          String(row.is_best_seller ?? "") === "1" ||
          String(row.is_best_seller ?? "").toLowerCase() === "true",
      ),
      isLimitedEdition: Boolean(
        row.is_limited_edition === 1 ||
          row.is_limited_edition === true ||
          String(row.is_limited_edition ?? "") === "1" ||
          String(row.is_limited_edition ?? "").toLowerCase() === "true",
      ),
      handle: row.slug,
      tags: row.tags ?? [],
      productType: row.category ?? "",
      stock: Math.max(row.stock_quantity ?? 0, available),
      available,
      priceRange: { minVariantPrice: price },
      images: {
        edges: optimizedImages.map((url) => ({
          node: { url, altText: row.name },
        })),
      },
      variants: { edges: variants.map((node) => ({ node })) },
      colorVariants: isListing
        ? colorVariants.map((cv) => ({ id: cv.id, name: cv.name, hex: cv.hex, imageUrl: cv.imageUrl, images: [] }))
        : colorVariants,
      options,
      frontShowcaseImage: (() => {
        const raw = row.front_showcase_image || (row as any).frontShowcaseImage || null;
        return typeof raw === "string" && raw.startsWith("data:image/")
          ? `/api/public/product-image?id=${encodeURIComponent(row.id)}&type=front&v=${vHash}`
          : raw;
      })(),
      backShowcaseImage: (() => {
        const raw = row.back_showcase_image || (row as any).backShowcaseImage || null;
        return typeof raw === "string" && raw.startsWith("data:image/")
          ? `/api/public/product-image?id=${encodeURIComponent(row.id)}&type=back&v=${vHash}`
          : raw;
      })(),
      frontShowcaseTitle: row.front_showcase_title || (row as any).frontShowcaseTitle || null,
      frontShowcaseSubtitle: row.front_showcase_subtitle || (row as any).frontShowcaseSubtitle || null,
      backShowcaseTitle: row.back_showcase_title || (row as any).backShowcaseTitle || null,
      backShowcaseSubtitle: row.back_showcase_subtitle || (row as any).backShowcaseSubtitle || null,
      createdAt: row.created_at || (row as any).createdAt || null,
      updatedAt: row.updated_at || (row as any).updatedAt || null,
    },
  };
}



let _seeded = false;

// Micro-cache (60s TTL) prevents redundant DB hits while ensuring edge consistency
const _productsCache = new Map<number, { data: CatalogProduct[]; timestamp: number }>();
const _productHandleCache = new Map<string, { data: CatalogProductNode | null; timestamp: number }>();
const _bestSellersCache = new Map<string, { data: CatalogProduct[]; timestamp: number }>();
const _limitedEditionCache = new Map<string, { data: CatalogProduct[]; timestamp: number }>();
const _relatedProductsCache = new Map<string, { data: CatalogProduct[]; timestamp: number }>();
export const _departmentProductsCache = new Map<string, { data: DepartmentProductsResult; timestamp: number }>();
const CATALOG_CACHE_TTL = 60_000;

export function invalidateCatalogCache() {
  _productsCache.clear();
  _productHandleCache.clear();
  _bestSellersCache.clear();
  _limitedEditionCache.clear();
  _relatedProductsCache.clear();
  _departmentProductsCache.clear();
  try {
    import("./product-images").then((m) => m.invalidateImageCache()).catch(() => {});
  } catch {
    /* non-fatal */
  }
  try {
    import("./admin.functions").then((m) => m.invalidateAdminProductsCache()).catch(() => {});
  } catch {
    /* non-fatal */
  }
  try {
    import("./admin-dashboard.functions").then((m) => m.invalidateAdminDashboardCache()).catch(() => {});
  } catch {
    /* non-fatal */
  }
  try {
    import("./featured-collections.functions").then((m) => m.invalidateFeaturedCollectionCache()).catch(() => {});
  } catch {
    /* non-fatal */
  }
  try {
    import("./bundles.functions").then((m) => m.invalidateBundlesCache()).catch(() => {});
  } catch {
    /* non-fatal */
  }
  try {
    import("./recommendations.functions")
      .then((m) => m.invalidateRecommendationCache())
      .catch(() => {});
  } catch {
    /* non-fatal */
  }
}

export async function seedInitialProductsIfNeeded() {
  if (_seeded) return;

  try {
    const sql = getSql();

    // Filter out any deleted products so they are NEVER re-seeded
    const deletedIds = new Set<string>();
    try {
      const { getDeletedProductIds } = await import("./fallback-products-manager.server");
      getDeletedProductIds().forEach((id) => deletedIds.add(id.toLowerCase().trim()));
    } catch {
      /* non-fatal */
    }

    // Check if store_settings has initial_catalog_seeded flag
    try {
      const settings = await sql`
        SELECT initial_catalog_seeded, deleted_product_ids FROM store_settings WHERE id = 'default' LIMIT 1
      `;
      if (settings && settings.length > 0) {
        if (settings[0].deleted_product_ids && Array.isArray(settings[0].deleted_product_ids)) {
          settings[0].deleted_product_ids.forEach((d: string) => deletedIds.add(String(d).toLowerCase().trim()));
        }
        if (settings[0].initial_catalog_seeded) {
          _seeded = true;
          return;
        }
      }
    } catch {
      // Table or column may not exist yet, proceed
    }

    // Quick existence check: If products table already has records, mark seeded and exit
    try {
      const existing = await sql`SELECT 1 FROM products LIMIT 1`;
      if (existing && existing.length > 0) {
        _seeded = true;
        try {
          await sql`UPDATE store_settings SET initial_catalog_seeded = true WHERE id = 'default'`;
        } catch {
          /* non-fatal */
        }
        return;
      }
    } catch {
      // Table may not exist yet or connection error, proceed
    }

    for (const p of FALLBACK_PRODUCTS) {
      if (deletedIds.has(p.id.toLowerCase()) || deletedIds.has(p.slug.toLowerCase())) {
        continue;
      }
      try {
        await sql`
          INSERT INTO products (
            id, name, slug, description, price, base_price, mrp, compare_at_price, is_tax_inclusive, currency, images, category, sizes, colors, stock_quantity, is_active, tags
          ) VALUES (
            ${p.id}, ${p.name}, ${p.slug}, ${p.description}, ${p.price}, ${p.price}, ${p.mrp ?? null}, ${p.compare_at_price ?? p.mrp ?? null}, ${p.is_tax_inclusive !== false}, ${p.currency},
            ${JSON.stringify(p.images)}::jsonb, ${p.category}, ${JSON.stringify(p.sizes)}::jsonb, ${JSON.stringify(p.colors)}::jsonb,
            ${p.stock_quantity}, ${p.is_active}, ${JSON.stringify(p.tags)}::jsonb
          ) ON CONFLICT (id) DO UPDATE SET
            mrp = COALESCE(products.mrp, EXCLUDED.mrp),
            compare_at_price = COALESCE(products.compare_at_price, EXCLUDED.compare_at_price);
        `;
      } catch {
        await sql`
          INSERT INTO products (
            id, name, slug, description, price, currency, images, category, sizes, colors, stock_quantity, is_active, tags
          ) VALUES (
            ${p.id}, ${p.name}, ${p.slug}, ${p.description}, ${p.price}, ${p.currency},
            ${JSON.stringify(p.images)}::jsonb, ${p.category}, ${JSON.stringify(p.sizes)}::jsonb, ${JSON.stringify(p.colors)}::jsonb,
            ${p.stock_quantity}, ${p.is_active}, ${JSON.stringify(p.tags)}::jsonb
          ) ON CONFLICT (id) DO NOTHING;
        `;
      }
      if (p.product_variants) {
        for (const v of p.product_variants) {
          try {
            await sql`
              INSERT INTO product_variants (
                id, product_id, size, color, sku, stock_quantity, reserved_stock, low_stock_threshold
              ) VALUES (
                ${v.id}, ${p.id}, ${v.size}, ${v.color}, ${v.sku || v.id}, ${v.stock_quantity}, ${v.reserved_stock}, ${v.low_stock_threshold}
              ) ON CONFLICT (id) DO NOTHING;
            `;
          } catch {
            // ignore
          }
        }
      }
    }

    try {
      await sql`UPDATE store_settings SET initial_catalog_seeded = true WHERE id = 'default'`;
    } catch {
      /* non-fatal */
    }

    _seeded = true;
  } catch (err) {
    console.warn("Seed initial products error:", err);
  }
}

/**
 * Direct high-performance query for published storefront products.
 * Compatible with Neon PostgreSQL, Cloudflare D1 (SQLite), and local fallback.
 * Uses a 2-step indexed query pattern to ensure universal database compatibility and zero truncation.
 */
export async function getPublishedProducts(first = 200): Promise<CatalogProduct[]> {
  const sql = getSql();

  try {
    let products: any[] = [];
    try {
      products = await sql`
        SELECT 
          p.id, p.name, p.slug, p.price, p.mrp, p.compare_at_price, p.is_tax_inclusive, p.currency,
          p.images,
          p.category, p.subcategory, p.collection, p.fit, p.department, p.production_type, p.is_featured, p.is_best_seller, p.is_limited_edition,
          p.sizes, p.colors, p.color_variants, p.stock_quantity, p.is_active, p.tags, p.updated_at
        FROM products p
        WHERE (p.is_active = 1 OR p.is_active = true OR p.is_active = 'true' OR p.is_active = '1' OR p.is_active IS NULL OR LOWER(p.status) = 'active')
        ORDER BY p.name ASC, p.id ASC
        LIMIT ${first}
      `;
    } catch {
      // Fallback for minimal column schemas
      products = await sql`
        SELECT 
          p.id, p.name, p.slug, p.price, p.mrp, p.compare_at_price, p.is_tax_inclusive, p.currency,
          p.images, p.category, p.sizes, p.colors, p.color_variants, p.stock_quantity, p.is_active, p.tags, p.updated_at
        FROM products p
        WHERE (p.is_active = 1 OR p.is_active = true OR p.is_active IS NULL)
        ORDER BY p.name ASC, p.id ASC
        LIMIT ${first}
      `.catch(() => []);
    }

    if (!products || products.length === 0) {
      return FALLBACK_PRODUCTS.map((r) => toCatalogProduct(r, true));
    }

    // Single batch query for variants
    const productIds = products.map((p: any) => String(p.id));
    let variantRows: any[] = [];
    if (productIds.length > 0) {
      try {
        variantRows = await sql`
          SELECT 
            id, product_id, size, color, color_hex, image_url, sku,
            stock_quantity, reserved_stock, low_stock_threshold
          FROM product_variants
          WHERE product_id IN (${productIds})
        `;
      } catch {
        variantRows = [];
      }
    }

    const variantsByProdId = new Map<string, VariantRow[]>();
    for (const v of variantRows || []) {
      const pId = String(v.product_id);
      if (!variantsByProdId.has(pId)) {
        variantsByProdId.set(pId, []);
      }
      variantsByProdId.get(pId)!.push({
        id: String(v.id),
        size: (v.size as string) || "",
        color: (v.color as string) || "",
        color_hex: (v.color_hex as string) || undefined,
        image_url: (v.image_url as string) || undefined,
        sku: (v.sku as string) || undefined,
        stock_quantity: Number(v.stock_quantity || 0),
        reserved_stock: Number(v.reserved_stock || 0),
        low_stock_threshold: Number(v.low_stock_threshold || 2),
      });
    }

    const rows: ProductRow[] = products.map((p: any) => ({
      id: String(p.id),
      name: p.name as string,
      slug: p.slug as string,
      description: null,
      price: Number(p.price || 0),
      mrp: p.mrp != null ? Number(p.mrp) : p.compare_at_price != null ? Number(p.compare_at_price) : null,
      compare_at_price: p.compare_at_price != null ? Number(p.compare_at_price) : null,
      is_tax_inclusive: p.is_tax_inclusive !== false,
      currency: (p.currency as string) || "INR",
      images: Array.isArray(p.images)
        ? p.images
        : typeof p.images === "string"
          ? JSON.parse(p.images)
          : [],
      category: (p.category as string) || null,
      subcategory: (p.subcategory as string) || null,
      collection: (p.collection as string) || null,
      fit: (p.fit as string) || null,
      department: (p.department as "men" | "women" | "unisex") || "men",
      production_type: (p.production_type as "dtf" | "embroidery") || "dtf",
      is_featured: Boolean(p.is_featured),
      is_best_seller: Boolean(
        p.is_best_seller === 1 ||
          p.is_best_seller === true ||
          p.is_best_seller === "1" ||
          p.is_best_seller === "true",
      ),
      is_limited_edition: Boolean(
        p.is_limited_edition === 1 ||
          p.is_limited_edition === true ||
          p.is_limited_edition === "1" ||
          p.is_limited_edition === "true",
      ),
      sizes: Array.isArray(p.sizes)
        ? p.sizes
        : typeof p.sizes === "string"
          ? JSON.parse(p.sizes)
          : [],
      colors: Array.isArray(p.colors)
        ? p.colors
        : typeof p.colors === "string"
          ? JSON.parse(p.colors)
          : [],
      color_variants: Array.isArray(p.color_variants)
        ? p.color_variants
        : typeof p.color_variants === "string"
          ? JSON.parse(p.color_variants)
          : [],
      stock_quantity: Number(p.stock_quantity || 0),
      is_active: Boolean(p.is_active),
      tags: Array.isArray(p.tags) ? p.tags : typeof p.tags === "string" ? JSON.parse(p.tags) : [],
      updated_at: p.updated_at,
      product_variants: variantsByProdId.get(String(p.id)) || [],
    }));

    return rows.map((r) => toCatalogProduct(r, true));
  } catch (err) {
    console.warn("[getPublishedProducts] Query error, falling back to safe catalog list:", err);
    return FALLBACK_PRODUCTS.map((r) => toCatalogProduct(r, true));
  }
}

export const fetchProductsServerFn = createServerFn({ method: "POST" })
  .inputValidator((d: { first?: number }) => ({ first: Number(d?.first || 200) }))
  .handler(async ({ data }): Promise<CatalogProduct[]> => {
    const first = data?.first || 200;

    // Check burst debounce cache first (2s TTL)
    const cached = _productsCache.get(first);
    if (cached && Date.now() - cached.timestamp < CATALOG_CACHE_TTL) {
      return cached.data;
    }

    try {
      const results = await getPublishedProducts(first);
      _productsCache.set(first, { data: results, timestamp: Date.now() });
      return results;
    } catch (err: any) {
      logServerSyncEvent("DATABASE_ERROR", {
        operation: "fetchProducts",
        status: "FAILED",
        error: err?.message || String(err),
      });
      console.warn("fetchProducts error:", err);
      return cached?.data || [];
    }
  });

export async function fetchProducts(first = 200): Promise<CatalogProduct[]> {
  try {
    const res = await fetchProductsServerFn({ data: { first } });
    return Array.isArray(res) ? res : [];
  } catch (err) {
    console.warn("fetchProducts wrapper error:", err);
    return [];
  }
}

export async function getProductByHandleDirect(handle: string): Promise<CatalogProductNode | null> {
  const handleKey = String(handle).toLowerCase().trim();

  // Check burst debounce cache first
  const cached = _productHandleCache.get(handleKey);
  if (cached && Date.now() - cached.timestamp < CATALOG_CACHE_TTL) {
    return cached.data;
  }

  try {
    const sql = getSql();

      // 1. Fetch main product record with direct indexed lookup
      let products: any[] = [];
      try {
        products =
          handle === handleKey
            ? await sql`
                SELECT 
                  p.id, p.name, p.slug, p.description, p.details_html, p.price, p.mrp, p.compare_at_price, p.is_tax_inclusive,
                  p.features, p.care_instructions, p.manufacturing_info, p.size_measurements,
                  p.currency, p.images, p.category, p.subcategory, p.collection, p.fit, p.department, p.production_type, p.is_featured, p.is_best_seller, p.is_limited_edition, p.sizes, p.colors, p.color_variants, p.stock_quantity, p.is_active, p.tags, p.updated_at,
                  p.sku, p.front_showcase_image, p.back_showcase_image, p.front_showcase_title, p.front_showcase_subtitle, p.back_showcase_title, p.back_showcase_subtitle
                FROM products p
                WHERE p.slug = ${handle} OR p.id = ${handle}
                LIMIT 1
              `
            : await sql`
                SELECT 
                  p.id, p.name, p.slug, p.description, p.details_html, p.price, p.mrp, p.compare_at_price, p.is_tax_inclusive,
                  p.features, p.care_instructions, p.manufacturing_info, p.size_measurements,
                  p.currency, p.images, p.category, p.subcategory, p.collection, p.fit, p.department, p.production_type, p.is_featured, p.is_best_seller, p.is_limited_edition, p.sizes, p.colors, p.color_variants, p.stock_quantity, p.is_active, p.tags, p.updated_at,
                  p.sku, p.front_showcase_image, p.back_showcase_image, p.front_showcase_title, p.front_showcase_subtitle, p.back_showcase_title, p.back_showcase_subtitle
                FROM products p
                WHERE p.slug = ${handle} OR p.id = ${handle} OR p.slug = ${handleKey}
                LIMIT 1
              `;
      } catch {
        // Fallback for minimal column schemas
        products = await sql`
          SELECT 
            p.id, p.name, p.slug, p.description, p.price, p.mrp, p.compare_at_price, p.is_tax_inclusive, p.currency, p.images, p.category, p.sizes, p.colors, p.color_variants, p.stock_quantity, p.is_active, p.tags, p.updated_at
          FROM products p
          WHERE p.slug = ${handle} OR p.id = ${handle} OR p.slug = ${handleKey}
          LIMIT 1
        `.catch(() => []);
      }

      if (!products || products.length === 0) {
        // Check fallback products by slug or id
        const fb = FALLBACK_PRODUCTS.find(
          (f) => f.slug?.toLowerCase() === handleKey || String(f.id).toLowerCase() === handleKey,
        );
        if (fb) {
          const result = toCatalogProduct(fb).node;
          _productHandleCache.set(handleKey, { data: result, timestamp: Date.now() });
          return result;
        }

        _productHandleCache.set(handleKey, { data: null, timestamp: Date.now() });
        return null;
      }

      const p = products[0];

      // 2. Fetch variants, highlights, specifications, and offers in a single D1 batch (or Promise.all fallback)
      const [variantsRes, highlightsRes, specsRes, offersRes] =
        typeof (sql as any).batch === "function"
          ? await (sql as any)
              .batch([
                {
                  strings: `SELECT id, size, color, color_hex, image_url, sku, stock_quantity, reserved_stock, low_stock_threshold FROM product_variants WHERE product_id = ?`,
                  values: [p.id],
                },
                {
                  strings: `SELECT id, product_id, image_url, title, description, display_order, is_active FROM product_highlights WHERE product_id = ? AND (is_active = 1 OR is_active IS NULL) ORDER BY display_order ASC, created_at ASC`,
                  values: [p.id],
                },
                {
                  strings: `SELECT id, product_id, label, value, display_order, is_active FROM product_specifications WHERE product_id = ? AND (is_active = 1 OR is_active IS NULL) ORDER BY display_order ASC, created_at ASC`,
                  values: [p.id],
                },
                {
                  strings: `SELECT id, product_id, title, description, discount_type, discount_value, promo_code, minimum_quantity, maximum_quantity, start_date, end_date, display_order, is_active, terms_and_conditions FROM product_offers WHERE product_id = ? AND (is_active = 1 OR is_active IS NULL) ORDER BY display_order ASC, created_at ASC`,
                  values: [p.id],
                },
              ])
              .catch(() => [[], [], [], []])
          : await Promise.all([
              sql`
                SELECT id, size, color, color_hex, image_url, sku, stock_quantity, reserved_stock, low_stock_threshold
                FROM product_variants
                WHERE product_id = ${p.id}
              `.catch(() => []),
              sql`
                SELECT id, product_id, image_url, title, description, display_order, is_active
                FROM product_highlights
                WHERE product_id = ${p.id} AND (is_active = 1 OR is_active = true OR is_active IS NULL)
                ORDER BY display_order ASC, created_at ASC
              `.catch(() => []),
              sql`
                SELECT id, product_id, label, value, display_order, is_active
                FROM product_specifications
                WHERE product_id = ${p.id} AND (is_active = 1 OR is_active = true OR is_active IS NULL)
                ORDER BY display_order ASC, created_at ASC
              `.catch(() => []),
              sql`
                SELECT id, product_id, title, description, discount_type, discount_value, promo_code, minimum_quantity, maximum_quantity, start_date, end_date, display_order, is_active, terms_and_conditions
                FROM product_offers
                WHERE product_id = ${p.id} AND (is_active = 1 OR is_active = true OR is_active IS NULL)
                ORDER BY display_order ASC, created_at ASC
              `.catch(() => []),
            ]);

      const variantRows: VariantRow[] = (variantsRes || []).map((v: any) => ({
        id: String(v.id),
        size: (v.size as string) || "",
        color: (v.color as string) || "",
        color_hex: (v.color_hex as string) || undefined,
        image_url: (v.image_url as string) || undefined,
        sku: (v.sku as string) || undefined,
        stock_quantity: Number(v.stock_quantity || 0),
        reserved_stock: Number(v.reserved_stock || 0),
        low_stock_threshold: Number(v.low_stock_threshold || 2),
      }));

      const highlightRows: ProductHighlightRow[] = (highlightsRes || []).map((h: any) => ({
        id: String(h.id),
        product_id: String(h.product_id || p.id),
        image_url: String(h.image_url),
        title: h.title ?? null,
        description: h.description ?? null,
        display_order: Number(h.display_order ?? 0),
        is_active: h.is_active !== false,
      }));

      const specRows: ProductSpecificationRow[] = (specsRes || []).map((s: any) => ({
        id: String(s.id),
        product_id: String(s.product_id || p.id),
        label: String(s.label),
        value: String(s.value),
        display_order: Number(s.display_order ?? 0),
        is_active: s.is_active !== false,
      }));

      const offerRows: ProductOfferRow[] = (offersRes || []).map((o: any) => ({
        id: String(o.id),
        product_id: String(o.product_id || p.id),
        title: String(o.title),
        description: o.description ?? null,
        discount_type: o.discount_type,
        discount_value: Number(o.discount_value || 0),
        promo_code: o.promo_code ?? null,
        minimum_quantity: Number(o.minimum_quantity || 1),
        maximum_quantity: o.maximum_quantity ? Number(o.maximum_quantity) : null,
        start_date: o.start_date ?? null,
        end_date: o.end_date ?? null,
        is_active: o.is_active !== false,
        display_order: Number(o.display_order ?? 0),
        terms_and_conditions: o.terms_and_conditions ?? null,
      }));

      const row: ProductRow = {
        id: String(p.id),
        name: p.name as string,
        slug: p.slug as string,
        description: (p.description as string) || null,
        details_html: (p.details_html as string) || null,
        price: Number(p.price || 0),
        mrp: p.mrp != null ? Number(p.mrp) : p.compare_at_price != null ? Number(p.compare_at_price) : null,
        compare_at_price: p.compare_at_price != null ? Number(p.compare_at_price) : null,
        is_tax_inclusive: p.is_tax_inclusive !== false,
        currency: (p.currency as string) || "INR",
        images: Array.isArray(p.images)
          ? p.images
          : typeof p.images === "string"
            ? JSON.parse(p.images)
            : [],
        category: (p.category as string) || null,
        subcategory: (p.subcategory as string) || null,
        collection: (p.collection as string) || null,
        fit: (p.fit as string) || null,
        department: (p.department as "men" | "women" | "unisex") || "men",
        production_type: (p.production_type as "dtf" | "embroidery") || "dtf",
        is_featured: Boolean(p.is_featured),
        is_best_seller: Boolean(
          p.is_best_seller === 1 ||
            p.is_best_seller === true ||
            p.is_best_seller === "1" ||
            p.is_best_seller === "true",
        ),
        is_limited_edition: Boolean(
          p.is_limited_edition === 1 ||
            p.is_limited_edition === true ||
            p.is_limited_edition === "1" ||
            p.is_limited_edition === "true",
        ),
        sizes: Array.isArray(p.sizes)
          ? p.sizes
          : typeof p.sizes === "string"
            ? JSON.parse(p.sizes)
            : [],
        colors: Array.isArray(p.colors)
          ? p.colors
          : typeof p.colors === "string"
            ? JSON.parse(p.colors)
            : [],
        color_variants: Array.isArray(p.color_variants)
          ? p.color_variants
          : typeof p.color_variants === "string"
            ? JSON.parse(p.color_variants)
            : [],
        stock_quantity: Number(p.stock_quantity || 0),
        is_active: Boolean(p.is_active),
        tags: Array.isArray(p.tags) ? p.tags : typeof p.tags === "string" ? JSON.parse(p.tags) : [],
        updated_at: p.updated_at,
        product_variants: variantRows,
        highlights: highlightRows,
        specifications: specRows,
        offers: offerRows,
        features: Array.isArray(p.features) ? p.features : typeof p.features === "string" ? JSON.parse(p.features) : [],
        care_instructions: Array.isArray(p.care_instructions) ? p.care_instructions : typeof p.care_instructions === "string" ? JSON.parse(p.care_instructions) : [],
        manufacturing_info: p.manufacturing_info ? (typeof p.manufacturing_info === "string" ? JSON.parse(p.manufacturing_info) : p.manufacturing_info) : null,
        size_measurements: Array.isArray(p.size_measurements) ? p.size_measurements : typeof p.size_measurements === "string" ? JSON.parse(p.size_measurements) : [],
        sku: p.sku || null,
        front_showcase_image: p.front_showcase_image || null,
        back_showcase_image: p.back_showcase_image || null,
        front_showcase_title: p.front_showcase_title || null,
        front_showcase_subtitle: p.front_showcase_subtitle || null,
        back_showcase_title: p.back_showcase_title || null,
        back_showcase_subtitle: p.back_showcase_subtitle || null,
      };

      const result = toCatalogProduct(row).node;
      _productHandleCache.set(handleKey, { data: result, timestamp: Date.now() });
      return result;
    } catch (err: any) {
      logServerSyncEvent("DATABASE_ERROR", {
        operation: "fetchProductByHandle",
        productId: handle,
        status: "FAILED",
        error: err?.message || String(err),
      });
      console.warn("fetchProductByHandle error:", err);
      return cached?.data || null;
    }
}

export async function getRelatedProductsDirect(params: {
  productId?: string | null;
  department?: string | null;
  category?: string | null;
  limit?: number;
}): Promise<CatalogProduct[]> {
  const limit = Math.min(16, Math.max(1, Number(params.limit || 6)));
  const dept = String(params.department || "all").toLowerCase().trim();
  const cat = String(params.category || "").toLowerCase().trim();
  const excludeId = String(params.productId || "").trim();
  const cacheKey = `${excludeId}|${dept}|${cat}|${limit}`;

  const cached = _relatedProductsCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CATALOG_CACHE_TTL) {
    return cached.data;
  }

  try {
    const sql = getSql();
    const fetchLimit = Math.min(20, limit * 3);
    const rows = (await sql`
      SELECT
        p.id, p.name, p.slug, p.price, p.mrp, p.compare_at_price, p.is_tax_inclusive, p.currency,
        p.images, p.category, p.subcategory, p.collection, p.fit, p.department, p.production_type,
        p.is_featured, p.is_best_seller, p.is_limited_edition, p.sizes, p.colors, p.stock_quantity,
        p.is_active, p.tags, p.updated_at
      FROM products p
      WHERE (p.is_active = 1 OR p.is_active = true OR p.is_active = 'true' OR p.is_active = '1' OR p.is_active IS NULL OR LOWER(p.status) = 'active')
        AND p.id != ${excludeId}
      ORDER BY
        CASE WHEN LOWER(COALESCE(p.department, 'men')) = ${dept} THEN 0 WHEN LOWER(COALESCE(p.department, 'men')) = 'unisex' THEN 1 ELSE 2 END ASC,
        CASE WHEN LOWER(COALESCE(p.category, '')) = ${cat} THEN 0 ELSE 1 END ASC,
        p.is_featured DESC,
        p.created_at DESC
      LIMIT ${fetchLimit}
    `.catch(() => [])) as any[];

    if (!rows || rows.length === 0) {
      const fb = FALLBACK_PRODUCTS.filter((f) => String(f.id) !== excludeId)
        .slice(0, limit)
        .map((r) => toCatalogProduct(r, true));
      _relatedProductsCache.set(cacheKey, { data: fb, timestamp: Date.now() });
      return fb;
    }

    const ids = rows.map((r) => String(r.id));
    const variantsRes =
      ids.length > 0
        ? await sql`
            SELECT id, product_id, size, color, color_hex, sku, stock_quantity, reserved_stock, low_stock_threshold
            FROM product_variants
            WHERE product_id IN (${ids})
          `.catch(() => [])
        : [];

    const variantsByProd = new Map<string, VariantRow[]>();
    for (const v of variantsRes || []) {
      const pId = String(v.product_id);
      if (!variantsByProd.has(pId)) variantsByProd.set(pId, []);
      variantsByProd.get(pId)!.push({
        id: String(v.id),
        size: (v.size as string) || "",
        color: (v.color as string) || "",
        color_hex: (v.color_hex as string) || undefined,
        sku: (v.sku as string) || undefined,
        stock_quantity: Number(v.stock_quantity || 0),
        reserved_stock: Number(v.reserved_stock || 0),
        low_stock_threshold: Number(v.low_stock_threshold || 2),
      });
    }

    const mapped = rows.slice(0, limit).map((p: any) =>
      toCatalogProduct(
        {
          id: String(p.id),
          name: p.name as string,
          slug: p.slug as string,
          description: null,
          price: Number(p.price || 0),
          mrp: p.mrp != null ? Number(p.mrp) : p.compare_at_price != null ? Number(p.compare_at_price) : null,
          compare_at_price: p.compare_at_price != null ? Number(p.compare_at_price) : null,
          is_tax_inclusive: p.is_tax_inclusive !== false,
          currency: (p.currency as string) || "INR",
          images: Array.isArray(p.images) ? p.images : typeof p.images === "string" ? JSON.parse(p.images) : [],
          category: (p.category as string) || null,
          subcategory: (p.subcategory as string) || null,
          collection: (p.collection as string) || null,
          fit: (p.fit as string) || null,
          department: (p.department as "men" | "women" | "unisex") || "men",
          production_type: (p.production_type as "dtf" | "embroidery") || "dtf",
          is_featured: Boolean(p.is_featured),
          is_best_seller: Boolean(
            p.is_best_seller === 1 ||
              p.is_best_seller === true ||
              p.is_best_seller === "1" ||
              p.is_best_seller === "true",
          ),
          is_limited_edition: Boolean(
            p.is_limited_edition === 1 ||
              p.is_limited_edition === true ||
              p.is_limited_edition === "1" ||
              p.is_limited_edition === "true",
          ),
          sizes: Array.isArray(p.sizes) ? p.sizes : typeof p.sizes === "string" ? JSON.parse(p.sizes) : [],
          colors: Array.isArray(p.colors) ? p.colors : typeof p.colors === "string" ? JSON.parse(p.colors) : [],
          color_variants: [],
          stock_quantity: Number(p.stock_quantity || 0),
          is_active: Boolean(p.is_active),
          tags: Array.isArray(p.tags) ? p.tags : typeof p.tags === "string" ? JSON.parse(p.tags) : [],
          updated_at: p.updated_at,
          product_variants: variantsByProd.get(String(p.id)) || [],
        },
        true,
      ),
    );

    _relatedProductsCache.set(cacheKey, { data: mapped, timestamp: Date.now() });
    return mapped;
  } catch (err) {
    console.warn("[getRelatedProductsDirect] error:", err);
    return [];
  }
}

export const fetchProductByHandleServerFn = createServerFn({ method: "POST" })
  .inputValidator((d: { handle: string }) => ({ handle: String(d.handle) }))
  .handler(async ({ data }): Promise<CatalogProductNode | null> => {
    return getProductByHandleDirect(data.handle);
  });

export async function fetchProductByHandle(handle: string): Promise<CatalogProductNode | null> {
  try {
    return await fetchProductByHandleServerFn({ data: { handle } });
  } catch (err) {
    console.warn("fetchProductByHandle wrapper error", err);
    return null;
  }
}

export function formatPrice(amount: string | number, currencyCode = "INR") {
  const value = typeof amount === "string" ? parseFloat(amount) : amount;
  const safeVal = Number.isFinite(value) ? value : 0;
  const hasDecimals = Math.abs(safeVal - Math.round(safeVal)) >= 0.005;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currencyCode || "INR",
      minimumFractionDigits: hasDecimals ? 2 : 0,
      maximumFractionDigits: hasDecimals ? 2 : 0,
    }).format(safeVal);
  } catch {
    return `${currencyCode} ${hasDecimals ? safeVal.toFixed(2) : safeVal.toFixed(0)}`;
  }
}

export interface DepartmentProductsInput {
  department: "men" | "women" | "unisex" | "all";
  category?: string;
  subcategory?: string;
  collection?: string;
  size?: string;
  minPrice?: number;
  maxPrice?: number;
  availability?: "all" | "in_stock" | "out_of_stock";
  discountOnly?: boolean;
  sort?: "featured" | "newest" | "price_asc" | "price_desc" | "best_selling" | "price-asc" | "price-desc" | "best-selling";
  q?: string;
  page?: number;
  limit?: number;
  includeUnisex?: boolean;
}

export interface DepartmentProductsResult {
  products: CatalogProduct[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  categories: Array<{ id: string; name: string; slug: string; count: number; imageUrl?: string }>;
  availableSizes: string[];
  minPrice: number;
  maxPrice: number;
  trending?: CatalogProduct[];
  newArrivals?: CatalogProduct[];
  bestSellers?: CatalogProduct[];
}

export const fetchDepartmentProductsServerFn = createServerFn({ method: "POST" })
  .inputValidator((d: DepartmentProductsInput) => ({
    department: (d?.department || "all") as "men" | "women" | "unisex" | "all",
    category: d?.category ? String(d.category).trim() : undefined,
    subcategory: d?.subcategory ? String(d.subcategory).trim() : undefined,
    collection: d?.collection ? String(d.collection).trim() : undefined,
    size: d?.size ? String(d.size).trim() : undefined,
    minPrice: typeof d?.minPrice === "number" ? d.minPrice : undefined,
    maxPrice: typeof d?.maxPrice === "number" ? d.maxPrice : undefined,
    availability: d?.availability || "all",
    discountOnly: Boolean(d?.discountOnly),
    sort: d?.sort || "featured",
    q: d?.q ? String(d.q).trim() : undefined,
    page: Math.max(1, Number(d?.page) || 1),
    limit: Math.min(100, Math.max(1, Number(d?.limit) || 24)),
    includeUnisex: d?.includeUnisex !== false,
  }))
  .handler(async ({ data }): Promise<DepartmentProductsResult> => {
    const cacheKey = JSON.stringify(data);
    const cached = _departmentProductsCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < 30_000) {
      return cached.data;
    }

    const sql = getSql();
    const {
      department,
      category,
      subcategory,
      collection,
      size,
      minPrice,
      maxPrice,
      availability,
      discountOnly,
      sort,
      q,
      page,
      limit,
      includeUnisex,
    } = data;

    try {
      // 1. Fetch real sales count from order items for real best-seller sorting
      const salesMap = new Map<string, number>();
      try {
        const orderSales = await sql`
          SELECT product_id, SUM(quantity) as sold_qty
          FROM order_items
          WHERE product_id IS NOT NULL
          GROUP BY product_id
        `;
        for (const row of orderSales || []) {
          if (row.product_id) {
            salesMap.set(String(row.product_id).toLowerCase(), Number(row.sold_qty || 0));
          }
        }
      } catch {
        /* non-fatal */
      }

      // 2. Fetch all published products with department data
      const rows = await sql`
        SELECT 
          p.id, p.name, p.slug, p.description, p.details_html, p.price, p.mrp, p.compare_at_price, p.is_tax_inclusive,
          p.images, p.category, p.subcategory, p.collection, p.fit, p.department, p.production_type, p.is_featured, p.is_best_seller, p.is_limited_edition,
          p.sizes, p.colors, p.color_variants, p.stock_quantity, p.is_active, p.tags, p.created_at, p.updated_at
        FROM products p
        WHERE (p.is_active = 1 OR p.is_active = true OR p.is_active = 'true' OR p.is_active = '1' OR p.is_active IS NULL OR LOWER(p.status) = 'active')
        ORDER BY p.is_featured DESC, p.created_at DESC
      `;

      const allProductRows: ProductRow[] = (rows || []).map((p: any) => ({
        id: String(p.id),
        name: String(p.name),
        slug: String(p.slug),
        description: p.description ? String(p.description) : "",
        details_html: p.details_html ? String(p.details_html) : null,
        price: Number(p.price) || 0,
        mrp: p.mrp != null ? Number(p.mrp) : null,
        compare_at_price: p.compare_at_price != null ? Number(p.compare_at_price) : null,
        is_tax_inclusive: p.is_tax_inclusive !== false,
        currency: "INR",
        images: Array.isArray(p.images)
          ? p.images
          : typeof p.images === "string"
          ? JSON.parse(p.images)
          : [],
        category: (p.category as string) || null,
        subcategory: (p.subcategory as string) || null,
        collection: (p.collection as string) || null,
        fit: (p.fit as string) || null,
        department: (p.department as "men" | "women" | "unisex") || "men",
        production_type: (p.production_type as "dtf" | "embroidery") || "dtf",
        is_featured: Boolean(p.is_featured),
        is_best_seller: Boolean(
          p.is_best_seller === 1 ||
            p.is_best_seller === true ||
            p.is_best_seller === "1" ||
            p.is_best_seller === "true",
        ),
        is_limited_edition: Boolean(
          p.is_limited_edition === 1 ||
            p.is_limited_edition === true ||
            p.is_limited_edition === "1" ||
            p.is_limited_edition === "true",
        ),
        sizes: Array.isArray(p.sizes)
          ? p.sizes
          : typeof p.sizes === "string"
          ? JSON.parse(p.sizes)
          : ["S", "M", "L", "XL", "XXL"],
        colors: Array.isArray(p.colors)
          ? p.colors
          : typeof p.colors === "string"
          ? JSON.parse(p.colors)
          : ["Black"],
        color_variants: Array.isArray(p.color_variants)
          ? p.color_variants
          : typeof p.color_variants === "string"
          ? JSON.parse(p.color_variants)
          : [],
        stock_quantity: Number(p.stock_quantity) || 0,
        is_active: p.is_active === 1 || p.is_active === true,
        tags: Array.isArray(p.tags)
          ? p.tags
          : typeof p.tags === "string"
          ? JSON.parse(p.tags)
          : [],
        created_at: p.created_at ? String(p.created_at) : undefined,
        updated_at: p.updated_at ? String(p.updated_at) : undefined,
      }));

      // 3. Filter by department
      let filtered = allProductRows.filter((p) => {
        const pDept = (p.department || "men").toLowerCase();
        if (department === "all") return true;
        if (pDept === department) return true;
        if (includeUnisex && pDept === "unisex") return true;
        return false;
      });

      // Compute metadata facets for this department
      const allSizesSet = new Set<string>();
      let deptMinPrice = Infinity;
      let deptMaxPrice = 0;
      const categoryCounts = new Map<string, number>();

      for (const p of filtered) {
        if (Array.isArray(p.sizes)) {
          p.sizes.forEach((s) => allSizesSet.add(s));
        }
        if (p.price < deptMinPrice) deptMinPrice = p.price;
        if (p.price > deptMaxPrice) deptMaxPrice = p.price;
        if (p.category) {
          categoryCounts.set(p.category, (categoryCounts.get(p.category) || 0) + 1);
        }
      }

      // 4. Apply search query
      if (q) {
        const query = q.toLowerCase();
        filtered = filtered.filter((p) => {
          const matchName = p.name.toLowerCase().includes(query);
          const matchSlug = p.slug.toLowerCase().includes(query);
          const matchCat = (p.category || "").toLowerCase().includes(query);
          const matchSubcat = (p.subcategory || "").toLowerCase().includes(query);
          const matchTags = (p.tags || []).some((t) => t.toLowerCase().includes(query));
          return matchName || matchSlug || matchCat || matchSubcat || matchTags;
        });
      }

      // 5. Apply category filter
      if (category && category !== "all") {
        const catLow = category.toLowerCase();
        filtered = filtered.filter(
          (p) =>
            (p.category && p.category.toLowerCase() === catLow) ||
            (p.tags && p.tags.some((t) => t.toLowerCase() === catLow))
        );
      }

      // 6. Apply subcategory filter
      if (subcategory) {
        const subLow = subcategory.toLowerCase();
        filtered = filtered.filter((p) => p.subcategory && p.subcategory.toLowerCase() === subLow);
      }

      // 7. Apply collection filter
      if (collection) {
        const colLow = collection.toLowerCase();
        filtered = filtered.filter((p) => p.collection && p.collection.toLowerCase() === colLow);
      }

      // 8. Apply size filter
      if (size) {
        filtered = filtered.filter((p) => Array.isArray(p.sizes) && p.sizes.includes(size));
      }

      // 9. Apply price range
      if (typeof minPrice === "number") {
        filtered = filtered.filter((p) => p.price >= minPrice);
      }
      if (typeof maxPrice === "number") {
        filtered = filtered.filter((p) => p.price <= maxPrice);
      }

      // 10. Apply availability
      if (availability === "in_stock") {
        filtered = filtered.filter((p) => p.stock_quantity > 0);
      } else if (availability === "out_of_stock") {
        filtered = filtered.filter((p) => p.stock_quantity <= 0);
      }

      // 11. Apply discount only
      if (discountOnly) {
        filtered = filtered.filter((p) => p.mrp != null && p.mrp > p.price);
      }

      // 12. Apply sorting
      filtered.sort((a, b) => {
        if (sort === "price_asc" || sort === "price-asc") {
          return a.price - b.price;
        }
        if (sort === "price_desc" || sort === "price-desc") {
          return b.price - a.price;
        }
        if (sort === "newest") {
          const tA = a.created_at ? new Date(a.created_at).getTime() : 0;
          const tB = b.created_at ? new Date(b.created_at).getTime() : 0;
          return tB - tA;
        }
        if (sort === "best_selling" || sort === "best-selling") {
          const soldA = salesMap.get(a.id.toLowerCase()) || 0;
          const soldB = salesMap.get(b.id.toLowerCase()) || 0;
          if (soldB !== soldA) return soldB - soldA;
          return (b.is_featured ? 1 : 0) - (a.is_featured ? 1 : 0);
        }
        // Default "featured"
        if (Boolean(b.is_featured) !== Boolean(a.is_featured)) {
          return b.is_featured ? 1 : -1;
        }
        return (b.stock_quantity > 0 ? 1 : 0) - (a.stock_quantity > 0 ? 1 : 0);
      });

      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const offset = (page - 1) * limit;
      const pageSlice = filtered.slice(offset, offset + limit);
      const hasMore = page < totalPages;

      const catalogProducts = pageSlice.map((r) => toCatalogProduct(r, true));

      // Build category list with actual counts
      let categoryList: Array<{ id: string; name: string; slug: string; count: number; imageUrl?: string }> = [];
      try {
        const dbCats = await sql`
          SELECT id, name, slug, department, image_url
          FROM categories
          WHERE is_active = 1
          ORDER BY display_order ASC, name ASC
        `;
        const matched = new Set<string>();
        for (const cat of dbCats || []) {
          const cDept = String(cat.department || "unisex").toLowerCase();
          if (department === "all" || cDept === "unisex" || cDept === department) {
            const count = categoryCounts.get(cat.name) || 0;
            categoryList.push({
              id: cat.id,
              name: cat.name,
              slug: cat.slug,
              count,
              imageUrl: cat.image_url || undefined,
            });
            matched.add(cat.name.toLowerCase());
          }
        }
        for (const [catName, count] of categoryCounts.entries()) {
          if (!matched.has(catName.toLowerCase())) {
            categoryList.push({
              id: `cat_${catName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
              name: catName,
              slug: catName.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
              count,
            });
          }
        }
      } catch {
        categoryList = Array.from(categoryCounts.entries()).map(([name, count]) => ({
          id: `cat_${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
          name,
          slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          count,
        }));
      }

      // Pre-compute curated featured sets for the department so the UI never needs duplicate queries
      const deptBaseProducts = filtered;
      const trendingProducts = [...deptBaseProducts]
        .sort((a, b) => (b.is_featured ? 1 : 0) - (a.is_featured ? 1 : 0))
        .slice(0, 4)
        .map((r) => toCatalogProduct(r, true));

      const newArrivalsProducts = [...deptBaseProducts]
        .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
        .slice(0, 4)
        .map((r) => toCatalogProduct(r, true));

      const bestSellersProducts = [...deptBaseProducts]
        .sort((a, b) => {
          const bsDiff = (b.is_best_seller ? 1 : 0) - (a.is_best_seller ? 1 : 0);
          if (bsDiff !== 0) return bsDiff;
          return (salesMap.get(String(b.id).toLowerCase()) || 0) - (salesMap.get(String(a.id).toLowerCase()) || 0);
        })
        .slice(0, 4)
        .map((r) => toCatalogProduct(r, true));

      const result: DepartmentProductsResult = {
        products: catalogProducts,
        total,
        page,
        limit,
        totalPages,
        hasMore,
        categories: categoryList,
        availableSizes: Array.from(allSizesSet).sort(),
        minPrice: Number.isFinite(deptMinPrice) ? deptMinPrice : 0,
        maxPrice: deptMaxPrice > 0 ? deptMaxPrice : 2999,
        trending: trendingProducts,
        newArrivals: newArrivalsProducts,
        bestSellers: bestSellersProducts,
      };

      _departmentProductsCache.set(cacheKey, { data: result, timestamp: Date.now() });
      return result;
    } catch (err: any) {
      console.error("[fetchDepartmentProductsServerFn] Error:", err);
      return {
        products: [],
        total: 0,
        page: 1,
        limit,
        totalPages: 1,
        hasMore: false,
        categories: [],
        availableSizes: ["S", "M", "L", "XL", "XXL"],
        minPrice: 0,
        maxPrice: 2999,
      };
    }
  });

export async function fetchDepartmentProducts(input: DepartmentProductsInput): Promise<DepartmentProductsResult> {
  try {
    return await fetchDepartmentProductsServerFn({ data: input });
  } catch (err) {
    console.warn("fetchDepartmentProducts error:", err);
    return {
      products: [],
      total: 0,
      page: 1,
      limit: input.limit || 24,
      totalPages: 1,
      hasMore: false,
      categories: [],
      availableSizes: ["S", "M", "L", "XL", "XXL"],
      minPrice: 0,
      maxPrice: 2999,
    };
  }
}

export const fetchCategoriesByDepartmentServerFn = createServerFn({ method: "POST" })
  .inputValidator((d: { department?: "men" | "women" | "unisex" | "all" }) => ({
    department: d?.department || "all",
  }))
  .handler(async ({ data }) => {
    const sql = getSql();
    try {
      const rows = await sql`
        SELECT id, name, slug, department, description, image_url, display_order, is_active
        FROM categories
        WHERE (is_active = 1 OR is_active = true OR is_active = 'true' OR is_active = '1' OR is_active IS NULL)
        ORDER BY display_order ASC, name ASC
      `;
      const dept = data.department;
      return (rows || []).filter((r: any) => {
        if (dept === "all") return true;
        const d = String(r.department || "unisex").toLowerCase();
        return d === "unisex" || d === dept;
      });
    } catch {
      return [];
    }
  });

export async function fetchCategoriesByDepartment(department?: "men" | "women" | "unisex" | "all") {
  try {
    return await fetchCategoriesByDepartmentServerFn({ data: { department } });
  } catch {
    return [];
  }
}

export const fetchCollectionsByDepartmentServerFn = createServerFn({ method: "POST" })
  .inputValidator((d: { department?: "men" | "women" | "unisex" | "all" }) => ({
    department: d?.department || "all",
  }))
  .handler(async ({ data }) => {
    const sql = getSql();
    try {
      const rows = await sql`
        SELECT id, name, slug, department, description, image_url, banner_url, display_order, is_active
        FROM collections
        WHERE (is_active = 1 OR is_active = true OR is_active = 'true' OR is_active = '1' OR is_active IS NULL)
        ORDER BY display_order ASC, name ASC
      `;
      const dept = data.department;
      return (rows || []).filter((r: any) => {
        if (dept === "all") return true;
        const d = String(r.department || "unisex").toLowerCase();
        return d === "unisex" || d === dept;
      });
    } catch {
      return [];
    }
  });

export async function fetchCollectionsByDepartment(department?: "men" | "women" | "unisex" | "all") {
  try {
    return await fetchCollectionsByDepartmentServerFn({ data: { department } });
  } catch {
    return [];
  }
}

export const DENIM_FITS = ["Baggy", "Cargo", "Wide-Leg", "Straight", "Distressed"] as const;
export const DENIM_WAIST_SIZES = ["28", "30", "32", "34", "36"] as const;

export function isDenimProductNode(node?: Partial<CatalogProductNode> | null): boolean {
  if (!node) return false;
  const cat = String(node.productType || (node as any).category || "").toLowerCase().trim();
  const col = String(node.collection || "").toLowerCase().trim();
  const tags = Array.isArray(node.tags) ? node.tags.map((t) => String(t).toLowerCase().trim()) : [];
  return cat === "denim" || col === "denim" || tags.includes("denim");
}

export const fetchDenimProductsServerFn = createServerFn({ method: "POST" })
  .inputValidator((d?: { fit?: string; q?: string; sort?: string }) => ({
    fit: d?.fit ? String(d.fit).trim() : undefined,
    q: d?.q ? String(d.q).trim() : undefined,
    sort: d?.sort || "featured",
  }))
  .handler(async (): Promise<CatalogProduct[]> => {
    const all = await getPublishedProducts(200);
    return all.filter((p) => isDenimProductNode(p.node));
  });

export type CategoryBestSellersType = "men" | "women" | "denim";

export async function getCategoryBestSellersDirect(
  category: CategoryBestSellersType,
): Promise<CatalogProduct[]> {
  const catKey = category === "women" ? "women" : category === "denim" ? "denim" : "men";
  const cached = _bestSellersCache.get(catKey);
  if (cached && Date.now() - cached.timestamp < CATALOG_CACHE_TTL) {
    return cached.data;
  }

  const all = await getPublishedProducts(250);
  const inCategory = all.filter((p) => {
    if (catKey === "denim") return isDenimProductNode(p.node);
    const dept = (p.node.department || "men").toLowerCase();
    return dept === catKey || dept === "unisex";
  });

  // Primary rule: return explicitly toggled Best Sellers for this category
  const marked = inCategory.filter((p) => Boolean(p.node.isBestSeller));
  if (marked.length > 0) {
    const sorted = [...marked].sort((a, b) => {
      const fDiff = (b.node.isFeatured ? 1 : 0) - (a.node.isFeatured ? 1 : 0);
      if (fDiff !== 0) return fDiff;
      return (b.node.available ?? 0) - (a.node.available ?? 0);
    });
    _bestSellersCache.set(catKey, { data: sorted, timestamp: Date.now() });
    return sorted;
  }

  // Fallback for Men/Women: check curated featured_collections if admin populated that table
  if (catKey === "men" || catKey === "women") {
    try {
      const { getPublicFeaturedCollection } = await import("./featured-collections.functions");
      const featuredRes = await getPublicFeaturedCollection({
        data: { id: catKey === "women" ? "women_best_sellers" : "men_best_sellers" },
      });
      if (featuredRes?.isEnabled && Array.isArray(featuredRes.products) && featuredRes.products.length > 0) {
        _bestSellersCache.set(catKey, { data: featuredRes.products, timestamp: Date.now() });
        return featuredRes.products;
      }
    } catch {
      /* non-fatal fallback */
    }
  }

  // Fallback so category best-sellers page is never empty when none are explicitly tagged yet
  const fallbackList = [...inCategory]
    .sort((a, b) => {
      const fDiff = (b.node.isFeatured ? 1 : 0) - (a.node.isFeatured ? 1 : 0);
      if (fDiff !== 0) return fDiff;
      return (b.node.available ?? 0) - (a.node.available ?? 0);
    })
    .slice(0, 12);
  _bestSellersCache.set(catKey, { data: fallbackList, timestamp: Date.now() });
  return fallbackList;
}

export const fetchCategoryBestSellersServerFn = createServerFn({ method: "POST" })
  .inputValidator((d: { category: CategoryBestSellersType }) => ({
    category: (d?.category === "women"
      ? "women"
      : d?.category === "denim"
        ? "denim"
        : "men") as CategoryBestSellersType,
  }))
  .handler(async ({ data }): Promise<CatalogProduct[]> => {
    return getCategoryBestSellersDirect(data.category);
  });

export async function fetchCategoryBestSellers(
  category: CategoryBestSellersType,
): Promise<CatalogProduct[]> {
  try {
    const res = await fetchCategoryBestSellersServerFn({ data: { category } });
    return Array.isArray(res) ? res : [];
  } catch (err) {
    console.warn("fetchCategoryBestSellers error:", err);
    return [];
  }
}

export async function fetchDenimProducts(): Promise<CatalogProduct[]> {
  try {
    const res = await fetchDenimProductsServerFn({ data: {} });
    return Array.isArray(res) ? res : [];
  } catch (err) {
    console.warn("fetchDenimProducts error:", err);
    return [];
  }
}

export const fetchEmbroideryProductsServerFn = createServerFn({ method: "POST" })
  .inputValidator((d?: { q?: string; category?: string; sort?: string }) => ({
    q: d?.q ? String(d?.q).trim() : undefined,
    category: d?.category ? String(d?.category).trim() : undefined,
    sort: d?.sort || "featured",
  }))
  .handler(async (): Promise<CatalogProduct[]> => {
    const all = await getPublishedProducts(200);
    return all.filter((p) => {
      const pType = (p.node.productionType || (p.node as any).production_type || "dtf").toLowerCase().trim();
      return pType === "embroidery";
    });
  });

export function isLimitedEditionProductNode(node?: Partial<CatalogProductNode> | null): boolean {
  if (!node) return false;
  const col = String(node.collection || "").toLowerCase().trim();
  return Boolean(node.isLimitedEdition) || col === "limited-edition" || col === "limited edition";
}

export async function getLimitedEditionProductsDirect(): Promise<CatalogProduct[]> {
  const cached = _limitedEditionCache.get("all");
  if (cached && Date.now() - cached.timestamp < CATALOG_CACHE_TTL) {
    return cached.data;
  }

  const all = await getPublishedProducts(250);
  const limited = all
    .filter((p) => isLimitedEditionProductNode(p.node))
    .sort((a, b) => {
      const fDiff = (b.node.isFeatured ? 1 : 0) - (a.node.isFeatured ? 1 : 0);
      if (fDiff !== 0) return fDiff;
      return new Date(b.node.updatedAt || b.node.createdAt || 0).getTime() -
        new Date(a.node.updatedAt || a.node.createdAt || 0).getTime();
    });

  _limitedEditionCache.set("all", { data: limited, timestamp: Date.now() });
  return limited;
}

export const fetchLimitedEditionProductsServerFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<CatalogProduct[]> => {
    return getLimitedEditionProductsDirect();
  },
);

export async function fetchLimitedEditionProducts(): Promise<CatalogProduct[]> {
  try {
    const res = await fetchLimitedEditionProductsServerFn();
    return Array.isArray(res) ? res : [];
  } catch (err) {
    console.warn("fetchLimitedEditionProducts error:", err);
    return [];
  }
}

