import { getSql } from "@/lib/db";
import {
  OVERSIZED_TEE_SIZE_CHART,
  getSleeveMeasurement,
  isOversizedTeeProduct,
  sortGarmentMeasurements,
  type ProductColorVariant,
} from "./fallback-products";

export type AdminCtx = {
  userId?: string;
  user?: {
    email?: string;
    role?: string;
    id?: string;
    fullName?: string | null;
    status?: string;
    permissions?: Record<string, string[]>;
  };
  isAdmin?: boolean;
  [key: string]: any;
};

export const STAFF_MODULES = [
  "dashboard",
  "products",
  "orders",
  "inventory",
  "coupons",
  "customers",
  "returns",
  "reviews",
  "designs",
  "marketing",
  "analytics",
  "shipping",
  "payments",
  "website",
  "staff",
  "settings",
] as const;

export type StaffModule = (typeof STAFF_MODULES)[number];

export const STAFF_ACTIONS = ["view", "create", "edit", "delete", "publish", "manage"] as const;

export type StaffAction = (typeof STAFF_ACTIONS)[number];

export function hasStaffPermission(
  role?: string | null,
  customPermissions?: Record<string, string[]> | null,
  module?: string,
  action: string = "view",
): boolean {
  if (!role) return false;
  const r = role.toLowerCase().trim();

  // Super Admin has unrestricted access to everything
  if (r === "super admin" || r === "super_admin") return true;

  // Check custom permission override if provided
  if (module && customPermissions && typeof customPermissions === "object") {
    const modPerms = customPermissions[module];
    if (Array.isArray(modPerms)) {
      if (modPerms.includes("manage") || modPerms.includes(action) || modPerms.includes("*")) {
        return true;
      }
    }
  }

  // Admin role defaults
  if (r === "admin" || r === "administrator") {
    if (module === "staff" && (action === "delete" || action === "manage")) {
      return false; // Only Super Admin can manage/delete other staff credentials
    }
    if (module === "settings" && action === "delete") {
      return false; // Danger zone wipe is Super Admin only
    }
    return true;
  }

  // Manager role defaults
  if (r === "manager") {
    if (module === "staff") return action === "view";
    if (module === "settings") return action === "view";
    if (module === "website" && (action === "publish" || action === "delete")) return false;
    if (module === "payments" && (action === "edit" || action === "delete" || action === "manage"))
      return false;
    if (
      action === "delete" &&
      (module === "products" || module === "customers" || module === "orders")
    )
      return false;
    return true;
  }

  // Staff role defaults
  if (r === "staff") {
    if (
      module === "dashboard" ||
      module === "orders" ||
      module === "products" ||
      module === "inventory" ||
      module === "returns" ||
      module === "reviews" ||
      module === "designs"
    ) {
      if (action === "view") return true;
      if (
        action === "edit" &&
        (module === "orders" || module === "returns" || module === "inventory")
      )
        return true;
    }
    return false;
  }

  return false;
}

export async function assertAdmin(
  context: any,
  module: StaffModule | string = "dashboard",
  action: StaffAction | string = "view",
) {
  const userRole = context?.user?.role;
  if (userRole && (userRole === "Super Admin" || String(userRole).toLowerCase().includes("super"))) {
    return;
  }

  if (context?.isAdmin && userRole && hasStaffPermission(userRole, context?.user?.permissions, module, action)) {
    return;
  }

  const sql = getSql();
  const userId = context?.userId || context?.user?.id;
  const userEmail = context?.user?.email;
  if (!userId || !userEmail) {
    throw new Error("Forbidden: Staff access only");
  }
  const rows = await sql`
    SELECT role, email, status, permissions FROM profiles WHERE id::text = ${userId} AND LOWER(email) = LOWER(${userEmail}) LIMIT 1
  `;
  if (rows.length === 0) {
    throw new Error("Forbidden: Staff access only");
  }
  const r = rows[0];
  if (r.status === "Inactive" || r.status === "Suspended") {
    throw new Error("Forbidden: Account is inactive or suspended");
  }
  if (r.role === "Super Admin" || String(r.role).toLowerCase().includes("super") || hasStaffPermission(r.role, r.permissions, module, action)) {
    return;
  }
  throw new Error("Forbidden: Staff access only");
}

export async function assertSuperAdmin(context: any) {
  const sql = getSql();
  const userId = context?.userId || context?.user?.id;
  const userEmail = context?.user?.email;
  if (!userId || !userEmail) {
    throw new Error("Forbidden: Super Administrator access required");
  }

  const rows = await sql`SELECT role, email, status FROM profiles WHERE id::text = ${userId} AND LOWER(email) = LOWER(${userEmail}) LIMIT 1`;
  if (rows.length === 0) {
    throw new Error("Forbidden: Super Administrator access required");
  }
  const r = rows[0];
  if (r.status === "Inactive" || r.status === "Suspended") {
    throw new Error("Forbidden: Account is inactive or suspended");
  }
  const roleLower = String(r.role || "").toLowerCase().trim();
  if (roleLower === "super admin" || roleLower === "super_admin") {
    return;
  }

  throw new Error("Forbidden: Super Administrator access required");
}

export async function assertPermission(
  context: any,
  module: StaffModule | string,
  action: StaffAction | string = "view",
) {
  const userRole = context?.user?.role;
  if (userRole && (userRole === "Super Admin" || String(userRole).toLowerCase().includes("super"))) {
    return;
  }

  const perms = context?.user?.permissions;
  if (userRole && hasStaffPermission(userRole, perms, module, action)) {
    return;
  }

  const sql = getSql();
  const userId = context?.userId || context?.user?.id;
  const userEmail = context?.user?.email;
  if (!userId || !userEmail) throw new Error(`Forbidden: Insufficient permissions for ${module}:${action}`);

  const rows =
    await sql`SELECT role, email, permissions, status FROM profiles WHERE id::text = ${userId} AND LOWER(email) = LOWER(${userEmail}) LIMIT 1`;
  if (rows.length === 0)
    throw new Error(`Forbidden: Insufficient permissions for ${module}:${action}`);

  const r = rows[0];
  if (r.status === "Inactive" || r.status === "Suspended") {
    throw new Error("Forbidden: Account is inactive or suspended");
  }
  const dbRoleLower = String(r.role || "").toLowerCase().trim();
  if (dbRoleLower === "super admin" || dbRoleLower === "super_admin" || hasStaffPermission(r.role, r.permissions, module, action)) {
    return;
  }

  throw new Error(`Forbidden: You do not have permission to ${action} ${module}`);
}

export function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80);
}

export const ARCHIVED_TAG = "__archived";

export type ProductHighlightInput = {
  id?: string;
  imageUrl: string;
  title?: string | null;
  description?: string | null;
  displayOrder?: number;
  isActive?: boolean;
};

export type ProductSpecificationInput = {
  id?: string;
  label: string;
  value: string;
  displayOrder?: number;
  isActive?: boolean;
};

export type ProductOfferInput = {
  id?: string;
  title: string;
  description?: string | null;
  discountType?: "percentage" | "fixed_amount" | "buy_x_get_y" | "flat_price" | "coupon";
  discountValue?: number;
  promoCode?: string | null;
  minimumQuantity?: number;
  maximumQuantity?: number | null;
  eligibleProducts?: string[];
  eligibleCategories?: string[];
  startDate?: string | null;
  endDate?: string | null;
  isActive?: boolean;
  displayOrder?: number;
  termsAndConditions?: string | null;
};

export type ProductInput = {
  title: string;
  sku?: string | null;
  slug?: string | null;
  description?: string;
  detailsHtml?: string | null;
  price: string | number;
  mrp?: string | number | null;
  compareAtPrice?: string | number | null;
  isTaxInclusive?: boolean;
  sizes?: string[];
  colors?: string[];
  colorVariants?: ProductColorVariant[];
  tags?: string[];
  category?: string;
  subcategory?: string | null;
  collection?: string | null;
  fit?: string | null;
  department?: "men" | "women" | "unisex";
  productionType?: "dtf" | "embroidery";
  production_type?: "dtf" | "embroidery";
  isFeatured?: boolean | number;
  isBestSeller?: boolean | number;
  isLimitedEdition?: boolean | number;
  stock?: number;
  sizeStock?: Record<string, number>;
  images?: string[];
  isActive?: boolean;
  highlights?: ProductHighlightInput[];
  specifications?: ProductSpecificationInput[];
  offers?: ProductOfferInput[];
  features?: string[];
  careInstructions?: string[];
  manufacturingInfo?: {
    countryOfOrigin?: string;
    manufacturer?: string;
    marketedBy?: string;
    customerCare?: string;
    country_of_origin?: string;
    marketed_by?: string;
    customer_care?: string;
  };
  sizeMeasurements?: Array<{
    size: string;
    chest: string | number;
    length: string | number;
    shoulder: string | number;
    sleeveLength?: string | number;
    sleeve?: string | number;
    toFitChest?: string | number;
  }>;
  frontShowcaseImage?: string | null;
  backShowcaseImage?: string | null;
  frontShowcaseTitle?: string | null;
  frontShowcaseSubtitle?: string | null;
  backShowcaseTitle?: string | null;
  backShowcaseSubtitle?: string | null;
};

function cleanList(list?: string[]) {
  return Array.from(new Set((list ?? []).map((v) => String(v).trim()).filter(Boolean)));
}

/** Normalises + validates a product payload coming from the admin form. */
export function normalizeProductInput(d: ProductInput) {
  const title = String(d.title ?? "").trim();
  if (!title) throw new Error("Invalid product data: name is required");
  if (title.length > 200) throw new Error("Invalid product data: name is too long (max 200 chars)");

  const price = Number(d.price);
  if (!Number.isFinite(price) || price < 0)
    throw new Error("Invalid product data: price must be a number ≥ 0");

  // Validate MRP / compare_at_price
  let mrp: number | null = null;
  const rawMrp = d.mrp !== undefined && d.mrp !== null && d.mrp !== "" ? Number(d.mrp) : d.compareAtPrice !== undefined && d.compareAtPrice !== null && d.compareAtPrice !== "" ? Number(d.compareAtPrice) : null;
  if (rawMrp !== null && Number.isFinite(rawMrp) && rawMrp > 0) {
    if (price > rawMrp) {
      throw new Error(`Invalid pricing: Selling price (₹${price}) cannot exceed MRP (₹${rawMrp})`);
    }
    mrp = rawMrp;
  }

  const isTaxInclusive = d.isTaxInclusive !== false;

  const isDenim =
    String(d.category || "").toLowerCase().trim() === "denim" ||
    String(d.collection || "").toLowerCase().trim() === "denim";

  let sizes = cleanList(d.sizes);
  if (sizes.length === 0) {
    sizes = isDenim ? ["28", "30", "32", "34", "36"] : ["S", "M", "L", "XL", "XXL"];
  }

  const explicitStockSum =
    d.sizeStock && typeof d.sizeStock === "object"
      ? Object.values(d.sizeStock).reduce(
          (sum, v) => sum + Math.max(0, Math.round(Number(v) || 0)),
          0,
        )
      : 0;

  const passedTotalStock = Math.max(0, Math.round(Number(d.stock) || 0));
  const sizeStock: Record<string, number> = {};
  let totalStock = 0;

  if (explicitStockSum > 0) {
    for (const s of sizes) {
      const q = Math.max(0, Math.round(Number(d.sizeStock?.[s]) || 0));
      sizeStock[s] = q;
      totalStock += q;
    }
  } else if (passedTotalStock > 0) {
    totalStock = passedTotalStock;
    const base = Math.floor(totalStock / sizes.length);
    const rem = totalStock % sizes.length;
    sizes.forEach((s, idx) => {
      sizeStock[s] = base + (idx < rem ? 1 : 0);
    });
  } else {
    totalStock = 0;
    sizes.forEach((s) => {
      sizeStock[s] = 0;
    });
  }

  // Sanitize images: preserve valid URLs, data URLs, and paths
  const images = (d.images ?? [])
    .map((img) => String(img || "").trim())
    .filter((img) => img.length > 0);

  // Sanitize and validate highlights
  const rawHighlights = Array.isArray(d.highlights) ? d.highlights : [];
  const highlights = rawHighlights
    .filter((h) => h && typeof h === "object" && typeof h.imageUrl === "string" && h.imageUrl.trim().length > 0)
    .map((h, idx) => ({
      id: h.id ? String(h.id) : `hl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      imageUrl: String(h.imageUrl).trim(),
      title: h.title ? String(h.title).trim() : null,
      description: h.description ? String(h.description).trim() : null,
      displayOrder: typeof h.displayOrder === "number" && Number.isFinite(h.displayOrder) ? h.displayOrder : idx + 1,
      isActive: h.isActive !== false,
    }));

  // Sanitize and validate specifications
  const rawSpecs = Array.isArray(d.specifications) ? d.specifications : [];
  const specifications = rawSpecs
    .filter((s) => s && typeof s === "object" && String(s.label ?? "").trim().length > 0)
    .map((s, idx) => ({
      id: s.id ? String(s.id) : `sp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      label: String(s.label).trim(),
      value: String(s.value ?? "").trim(),
      displayOrder: typeof s.displayOrder === "number" && Number.isFinite(s.displayOrder) ? s.displayOrder : idx + 1,
      isActive: s.isActive !== false,
    }));

  // Sanitize and validate offers
  const rawOffers = Array.isArray(d.offers) ? d.offers : [];
  const offers = rawOffers
    .filter((o) => o && typeof o === "object" && String(o.title ?? "").trim().length > 0)
    .map((o, idx) => ({
      id: o.id ? String(o.id) : `po_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: String(o.title).trim(),
      description: o.description ? String(o.description).trim() : null,
      discountType: o.discountType || "percentage",
      discountValue: Math.max(0, Number(o.discountValue) || 0),
      promoCode: o.promoCode ? String(o.promoCode).trim().toUpperCase() : null,
      minimumQuantity: Math.max(1, Number(o.minimumQuantity) || 1),
      maximumQuantity: o.maximumQuantity ? Math.max(1, Number(o.maximumQuantity)) : null,
      eligibleProducts: Array.isArray(o.eligibleProducts) ? o.eligibleProducts : [],
      eligibleCategories: Array.isArray(o.eligibleCategories) ? o.eligibleCategories : [],
      startDate: o.startDate ? String(o.startDate) : null,
      endDate: o.endDate ? String(o.endDate) : null,
      isActive: o.isActive !== false,
      displayOrder: typeof o.displayOrder === "number" && Number.isFinite(o.displayOrder) ? o.displayOrder : idx + 1,
      termsAndConditions: o.termsAndConditions ? String(o.termsAndConditions).trim() : null,
    }));

  // Sanitize features
  const features = Array.isArray(d.features)
    ? d.features.map((f) => String(f).trim()).filter(Boolean)
    : [];

  // Sanitize care instructions
  const careInstructions = Array.isArray(d.careInstructions)
    ? d.careInstructions.map((c) => String(c).trim()).filter(Boolean)
    : [];

  // Sanitize manufacturing info
  const mInfo = (d.manufacturingInfo || {}) as any;
  const countryOrigin = mInfo.country_of_origin || mInfo.countryOfOrigin;
  const manufacturer = mInfo.manufacturer;
  const marketedBy = mInfo.marketed_by || mInfo.marketedBy;
  const customerCare = mInfo.customer_care || mInfo.customerCare;
  const manufacturingInfo = {
    country_of_origin: countryOrigin ? String(countryOrigin).trim() : undefined,
    manufacturer: manufacturer ? String(manufacturer).trim() : undefined,
    marketed_by: marketedBy ? String(marketedBy).trim() : undefined,
    customer_care: customerCare ? String(customerCare).trim() : undefined,
  };

  // Sanitize size measurements (preserve decimals accurately without rounding)
  const parseMeasurementScalar = (val: unknown): number | string => {
    const raw = val !== undefined && val !== null ? String(val).trim() : "";
    if (!raw) return "";
    if (/^-?\d+(?:\.\d+)?$/.test(raw)) {
      const n = Number(raw);
      if (Number.isFinite(n)) return n;
    }
    return raw;
  };

  const categoryVal = d.category?.trim() ? d.category.trim() : "Oversized Tees";
  const fitVal = d.fit?.trim() ? d.fit.trim() : null;
  const specFitVal = Array.isArray(d.specifications)
    ? d.specifications.find((s) => String(s?.label || "").toLowerCase().trim() === "fit")?.value
    : undefined;
  const isOversizedPayload = isOversizedTeeProduct({
    category: categoryVal,
    subcategory: d.subcategory?.trim() ? d.subcategory.trim() : null,
    collection: d.collection?.trim() ? d.collection.trim() : null,
    fit: fitVal || specFitVal || null,
    name: title,
    tags: cleanList(d.tags),
    specifications: Array.isArray(d.specifications) ? d.specifications : [],
  });

  const hasExplicitMeasurements = Array.isArray(d.sizeMeasurements);
  const rawMeasurements = hasExplicitMeasurements
    ? d.sizeMeasurements!
    : isOversizedPayload
      ? OVERSIZED_TEE_SIZE_CHART
      : [];

  const sizeMeasurements = sortGarmentMeasurements(
    rawMeasurements
      .filter((m) => m && typeof m === "object" && String(m.size ?? "").trim().length > 0)
      .map((m) => {
        const toFit = m.toFitChest !== undefined && m.toFitChest !== null ? String(m.toFitChest).trim() : "";
        const sleeveRaw = getSleeveMeasurement(m);
        return {
          size: String(m.size).trim().toUpperCase(),
          chest: parseMeasurementScalar(m.chest),
          length: parseMeasurementScalar(m.length),
          shoulder: parseMeasurementScalar(m.shoulder),
          sleeveLength: parseMeasurementScalar(sleeveRaw),
          ...(toFit ? { toFitChest: parseMeasurementScalar(toFit) } : {}),
        };
      }),
  );

  // Sanitize color variants
  const rawColorVariants = Array.isArray(d.colorVariants) ? d.colorVariants : [];
  const colorVariants: ProductColorVariant[] = rawColorVariants
    .filter((cv) => cv && typeof cv === "object" && String(cv.name ?? "").trim().length > 0)
    .map((cv, idx) => {
      const rawImgs = Array.isArray(cv.images) && cv.images.length > 0
        ? cv.images
        : (cv.imageUrl ? [cv.imageUrl] : []);
      const cvImages: string[] = rawImgs
        .map((img) => String(img || "").trim())
        .filter(Boolean);
      return {
        id: cv.id ? String(cv.id) : `cv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: String(cv.name).trim(),
        hex: cv.hex ? String(cv.hex).trim() : undefined,
        images: cvImages,
        imageUrl: cvImages[0] || "",
      };
    });

  const variantColorNames = colorVariants.map((cv) => cv.name);
  const rawColors = cleanList([...(d.colors ?? []), ...variantColorNames]);
  const colors = rawColors.length > 0 ? rawColors : ["Black"];

  let finalImages = images;
  if (finalImages.length === 0) {
    const allCvImages = colorVariants.flatMap((cv) => cv.images || (cv.imageUrl ? [cv.imageUrl] : []));
    if (allCvImages.length > 0) {
      finalImages = allCvImages;
    }
  }

  return {
    name: title,
    sku: d.sku?.trim() ? d.sku.trim() : null,
    slug: d.slug?.trim() ? slugify(d.slug.trim()) : null,
    description: d.description?.trim() ? d.description.trim() : null,
    details_html: d.detailsHtml?.trim() ? d.detailsHtml.trim() : null,
    price,
    mrp,
    compare_at_price: mrp,
    is_tax_inclusive: isTaxInclusive,
    images: finalImages.length > 0 ? finalImages : ["/placeholder-tee.jpg"],
    sizes,
    colors,
    color_variants: colorVariants,
    tags: cleanList(d.tags),
    category: d.category?.trim() ? d.category.trim() : "Oversized Tees",
    subcategory: d.subcategory?.trim() ? d.subcategory.trim() : null,
    collection: d.collection?.trim() ? d.collection.trim() : null,
    fit: d.fit?.trim() ? d.fit.trim() : null,
    department: ["men", "women", "unisex"].includes(String(d.department || "men").toLowerCase().trim())
      ? (String(d.department).toLowerCase().trim() as "men" | "women" | "unisex")
      : "men",
    production_type:
      String(d.productionType || d.production_type || "dtf").toLowerCase().trim() === "embroidery"
        ? ("embroidery" as const)
        : ("dtf" as const),
    is_featured: d.isFeatured ? 1 : 0,
    is_best_seller: d.isBestSeller ? 1 : 0,
    is_limited_edition: d.isLimitedEdition ? 1 : 0,
    stock_quantity: totalStock,
    sizeStock,
    is_active: d.isActive !== false,
    highlights,
    specifications,
    offers,
    features,
    care_instructions: careInstructions,
    manufacturing_info: manufacturingInfo,
    size_measurements: sizeMeasurements,
    front_showcase_image: d.frontShowcaseImage?.trim() ? d.frontShowcaseImage.trim() : null,
    back_showcase_image: d.backShowcaseImage?.trim() ? d.backShowcaseImage.trim() : null,
    front_showcase_title: d.frontShowcaseTitle?.trim() ? d.frontShowcaseTitle.trim() : null,
    front_showcase_subtitle: d.frontShowcaseSubtitle?.trim() ? d.frontShowcaseSubtitle.trim() : null,
    back_showcase_title: d.backShowcaseTitle?.trim() ? d.backShowcaseTitle.trim() : null,
    back_showcase_subtitle: d.backShowcaseSubtitle?.trim() ? d.backShowcaseSubtitle.trim() : null,
  };
}

/** Records an important admin action. Never throws — logging must not break the action. */
export async function logAudit(
  context: any,
  action: string,
  entityType: string | null,
  entityId: string | null,
  details: Record<string, unknown> = {},
  options?: {
    module?: string;
    targetName?: string;
    ipAddress?: string;
    userAgent?: string;
  },
) {
  try {
    const sql = getSql();
    const id = `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const actorId = context?.userId || context?.user?.id || "usr_system";
    const actorEmail = context?.user?.email || null;
    const mod = options?.module || entityType || "General";
    const targetName =
      options?.targetName || (details?.name as string) || (details?.title as string) || null;
    const ip = options?.ipAddress || null;
    const ua = options?.userAgent || null;

    await sql`
      INSERT INTO admin_audit_log (id, actor_id, actor_email, action, entity_type, entity_id, details, module, target_name, ip_address, user_agent)
      VALUES (
        ${id},
        ${actorId},
        ${actorEmail},
        ${action},
        ${entityType},
        ${entityId},
        ${JSON.stringify(details)}::jsonb,
        ${mod},
        ${targetName},
        ${ip},
        ${ua}
      );
    `;
  } catch (e) {
    console.warn("[Admin Audit] Notice:", e);
  }
}

/**
 * Makes sure a product has one inventory row per size/colour combination and synchronizes stock.
 */
export async function syncProductVariants(
  context: any,
  productId: string,
  sizes: string[],
  colors: string[],
  distributeTotal?: number,
  sizeStock?: Record<string, number>,
  colorVariants?: ProductColorVariant[],
  defaultImageUrl?: string | null,
) {
  const sql = getSql();
  const s = sizes.length ? sizes : [""];
  const c = colors.length ? colors : [""];
  const desired: Array<{ size: string; color: string }> = [];
  for (const color of c) for (const size of s) desired.push({ size, color });

  const existing = await sql`
    SELECT id, size, color, stock_quantity, reserved_stock
    FROM product_variants
    WHERE product_id::text = ${String(productId)}
  `;

  const key = (v: { size: string; color: string }) =>
    `${(v.size || "").trim()}|${(v.color || "").trim()}`;
  const existingMap = new Map<string, any>();
  for (const v of existing ?? []) {
    existingMap.set(key(v), v);
  }

  const hasExplicitSizeStock = Boolean(
    sizeStock &&
    Object.keys(sizeStock).length > 0 &&
    Object.values(sizeStock).some((val) => val > 0),
  );

  const getCvData = (colorName: string) => {
    const cv = colorVariants?.find(
      (c) => c.name.toLowerCase() === (colorName || "").toLowerCase().trim(),
    );
    const cvImg = cv?.images?.[0] || cv?.imageUrl || null;
    return {
      colorHex: cv?.hex || null,
      imageUrl: cvImg || defaultImageUrl || null,
    };
  };

  if (hasExplicitSizeStock) {
    // 1. Explicit per-size allocation
    for (const item of desired) {
      const k = key(item);
      const targetQty = Math.max(0, Math.round(Number(sizeStock![item.size]) || 0));
      const ex = existingMap.get(k);
      const { colorHex, imageUrl } = getCvData(item.color);
      if (ex) {
        await sql`
          UPDATE product_variants
          SET stock_quantity = ${targetQty},
              color_hex = COALESCE(${colorHex}, color_hex),
              image_url = ${imageUrl},
              updated_at = NOW()
          WHERE id::text = ${String(ex.id)}
        `;
      } else {
        const varId = `var_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        await sql`
          INSERT INTO product_variants (id, product_id, size, color, sku, stock_quantity, color_hex, image_url)
          VALUES (${varId}, ${String(productId)}, ${item.size}, ${item.color}, ${varId}, ${targetQty}, ${colorHex}, ${imageUrl});
        `;
      }
    }
  } else if (distributeTotal !== undefined && Number(distributeTotal) >= 0) {
    // 2. Distribute total across desired combinations
    const total = Math.max(0, Math.round(Number(distributeTotal)));
    const base = desired.length ? Math.floor(total / desired.length) : 0;
    const rem = desired.length ? total % desired.length : 0;

    for (let i = 0; i < desired.length; i++) {
      const item = desired[i];
      const k = key(item);
      const targetQty = base + (i < rem ? 1 : 0);
      const ex = existingMap.get(k);
      const { colorHex, imageUrl } = getCvData(item.color);
      if (ex) {
        await sql`
          UPDATE product_variants
          SET stock_quantity = ${targetQty},
              color_hex = COALESCE(${colorHex}, color_hex),
              image_url = ${imageUrl},
              updated_at = NOW()
          WHERE id::text = ${String(ex.id)}
        `;
      } else {
        const varId = `var_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        await sql`
          INSERT INTO product_variants (id, product_id, size, color, sku, stock_quantity, color_hex, image_url)
          VALUES (${varId}, ${String(productId)}, ${item.size}, ${item.color}, ${varId}, ${targetQty}, ${colorHex}, ${imageUrl});
        `;
      }
    }
  } else {
    // 3. Make sure any missing variants exist and existing variants have their image and color kept up-to-date
    for (const item of desired) {
      const k = key(item);
      const ex = existingMap.get(k);
      const { colorHex, imageUrl } = getCvData(item.color);
      if (ex) {
        await sql`
          UPDATE product_variants
          SET color_hex = COALESCE(${colorHex}, color_hex),
              image_url = ${imageUrl},
              updated_at = NOW()
          WHERE id::text = ${String(ex.id)}
        `;
      } else {
        const varId = `var_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        await sql`
          INSERT INTO product_variants (id, product_id, size, color, sku, stock_quantity, color_hex, image_url)
          VALUES (${varId}, ${String(productId)}, ${item.size}, ${item.color}, ${varId}, 0, ${colorHex}, ${imageUrl});
        `;
      }
    }
  }

  // Safely clean up stale variants that are not desired and have 0 reserved stock & no order references
  const wanted = new Set(desired.map(key));
  const stale = (existing ?? []).filter(
    (v: any) => !wanted.has(key(v)) && Number(v.reserved_stock || 0) === 0,
  );
  if (stale.length) {
    for (const st of stale) {
      const refs = await sql`
        SELECT count(*)::int as count FROM order_items WHERE variant_id::text = ${String(st.id)}
      `;
      if ((refs[0]?.count ?? 0) === 0) {
        await sql`DELETE FROM product_variants WHERE id::text = ${String(st.id)}`;
      }
    }
  }

  // Sync parent product total stock from sum of variants
  const varSum = await sql`
    SELECT COALESCE(SUM(stock_quantity), 0)::int as total
    FROM product_variants
    WHERE product_id::text = ${String(productId)}
  `;
  const finalTotal = Number(varSum[0]?.total ?? 0);
  await sql`
    UPDATE products
    SET stock_quantity = ${finalTotal}, updated_at = NOW()
    WHERE id::text = ${String(productId)}
  `;
}
