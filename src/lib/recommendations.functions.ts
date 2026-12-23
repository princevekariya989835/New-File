/**
 * Smart Shopping Bag Recommendations & Analytics Engine
 * Dynamically generates empty-bag discovery and complementary cross-sell recommendations
 * backed by live database catalog, active sales, categories, and admin-configured rules.
 */
import { createServerFn } from "@tanstack/react-start";
import { ensureDbSchema, getSql } from "@/lib/db";
import { requireAuth } from "@/lib/auth-middleware";
import { assertAdmin, logAudit } from "@/lib/admin-utils";
import { getPublishedProducts, type CatalogProduct, type CatalogProductNode } from "@/lib/catalog";

export type RecommendationContextType =
  | "empty_bag"
  | "tee_cross_sell"
  | "denim_cross_sell"
  | "mixed_cross_sell"
  | "custom_rule"
  | "fallback";

export type EmptyBagMode = "auto" | "manual";
export type EmptyBagPriority = "balanced" | "featured" | "best_sellers" | "new_arrivals";

export interface BagRecommendationSettings {
  enableEmptyBagRecommendations: boolean;
  enableCrossSelling: boolean;
  emptyBagHeading: string;
  emptyBagSubheading: string;
  emptyBagMode: EmptyBagMode;
  emptyBagPriority: EmptyBagPriority;
  manualEmptyProductIds: string[];
  maxProducts: number;
  enableQuickAdd: boolean;
  crossSellTeeHeading: string;
  crossSellTeeSubheading: string;
  crossSellDenimHeading: string;
  crossSellDenimSubheading: string;
  crossSellBothHeading: string;
  crossSellBothSubheading: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface SaveBagRecommendationSettingsInput {
  enableEmptyBagRecommendations: boolean;
  enableCrossSelling: boolean;
  emptyBagHeading: string;
  emptyBagSubheading: string;
  emptyBagMode: EmptyBagMode;
  emptyBagPriority: EmptyBagPriority;
  manualEmptyProductIds: string[];
  maxProducts: number;
  enableQuickAdd: boolean;
  crossSellTeeHeading: string;
  crossSellTeeSubheading: string;
  crossSellDenimHeading: string;
  crossSellDenimSubheading: string;
  crossSellBothHeading: string;
  crossSellBothSubheading: string;
}

export interface BagCategoryRule {
  id: string;
  name: string;
  triggerCategorySlugs: string[];
  triggerKeywords: string[];
  targetCategorySlugs: string[];
  targetKeywords: string[];
  heading: string;
  subheading: string;
  priority: number;
  isActive: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface SaveBagCategoryRuleInput {
  id?: string | null;
  name: string;
  triggerCategorySlugs: string[];
  triggerKeywords: string[];
  targetCategorySlugs: string[];
  targetKeywords: string[];
  heading: string;
  subheading?: string;
  priority?: number;
  isActive?: boolean;
}

export interface BagItemClassificationInput {
  productId?: string | null;
  productHandle?: string | null;
  productTitle?: string | null;
  productType?: string | null;
  selectedOptions?: Array<{ name: string; value: string }>;
}

export interface SmartBagRecommendationsResponse {
  hidden: boolean;
  contextType: RecommendationContextType;
  heading: string;
  subheading: string;
  enableQuickAdd: boolean;
  usedFallback: boolean;
  matchedRuleName: string | null;
  products: CatalogProduct[];
}

export interface RecommendationAnalyticsProductRow {
  productId: string;
  productTitle: string;
  clicks: number;
  cartAdditions: number;
  purchases: number;
  revenue: number;
}

export interface RecommendationAnalyticsSummary {
  impressions: number;
  clicks: number;
  quickAddClicks: number;
  cartAdditions: number;
  ordersWithRecommendedProducts: number;
  revenueFromRecommendedProducts: number;
  clickThroughRate: number;
  cartConversionRate: number;
  attributionMethod: string;
  topProducts: RecommendationAnalyticsProductRow[];
}

export const DEFAULT_BAG_RECOMMENDATION_SETTINGS: BagRecommendationSettings = {
  enableEmptyBagRecommendations: true,
  enableCrossSelling: true,
  emptyBagHeading: "You Might Like",
  emptyBagSubheading: "Find your next favourite fit.",
  emptyBagMode: "auto",
  emptyBagPriority: "balanced",
  manualEmptyProductIds: [],
  maxProducts: 8,
  enableQuickAdd: true,
  crossSellTeeHeading: "Complete Your Look",
  crossSellTeeSubheading: "Pair your tee with the perfect denim.",
  crossSellDenimHeading: "Style It With",
  crossSellDenimSubheading: "Find the perfect tee to match your denim.",
  crossSellBothHeading: "More Essentials For You",
  crossSellBothSubheading: "Complete your rotation with picks not yet in your bag.",
  updatedAt: null,
  updatedBy: null,
};

const REC_CACHE_TTL_MS = 60_000;
let _recSettingsCache: { row: any | null; timestamp: number } | null = null;
let _recRulesCache: { rows: any[]; timestamp: number } | null = null;
let _salesRankCache: { map: Map<string, number>; timestamp: number } | null = null;
let _recSchemaEnsured = false;

export function invalidateRecommendationCache() {
  _recSettingsCache = null;
  _recRulesCache = null;
  _salesRankCache = null;
}

function coerceBool(val: unknown, fallback = false): boolean {
  if (val === undefined || val === null) return fallback;
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val !== 0;
  const s = String(val).trim().toLowerCase();
  if (["1", "true", "t", "yes"].includes(s)) return true;
  if (["0", "false", "f", "no"].includes(s)) return false;
  return fallback;
}

function parseJsonStringArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map((x) => String(x || "").trim()).filter(Boolean);
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((x) => String(x || "").trim()).filter(Boolean);
        }
      } catch {
        return [];
      }
    }
    return trimmed
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function slugifyToken(val: string): string {
  return String(val || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function mapSettingsRow(row: any | null | undefined): BagRecommendationSettings {
  if (!row) return { ...DEFAULT_BAG_RECOMMENDATION_SETTINGS };
  const rawMax = Number(row.max_products);
  const maxProducts = Number.isFinite(rawMax) ? Math.max(2, Math.min(16, Math.round(rawMax))) : 8;
  const rawPriority = String(row.empty_bag_priority || "balanced").toLowerCase();
  const emptyBagPriority: EmptyBagPriority =
    rawPriority === "featured" || rawPriority === "best_sellers" || rawPriority === "new_arrivals"
      ? rawPriority
      : "balanced";

  return {
    enableEmptyBagRecommendations: coerceBool(row.enable_empty_bag_recommendations, true),
    enableCrossSelling: coerceBool(row.enable_cross_selling, true),
    emptyBagHeading:
      String(row.empty_bag_heading || "").trim() ||
      DEFAULT_BAG_RECOMMENDATION_SETTINGS.emptyBagHeading,
    emptyBagSubheading:
      row.empty_bag_subheading !== undefined && row.empty_bag_subheading !== null
        ? String(row.empty_bag_subheading).trim()
        : DEFAULT_BAG_RECOMMENDATION_SETTINGS.emptyBagSubheading,
    emptyBagMode: String(row.empty_bag_mode || "auto") === "manual" ? "manual" : "auto",
    emptyBagPriority,
    manualEmptyProductIds: parseJsonStringArray(row.manual_empty_product_ids),
    maxProducts,
    enableQuickAdd: coerceBool(row.enable_quick_add, true),
    crossSellTeeHeading:
      String(row.cross_sell_tee_heading || "").trim() ||
      DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellTeeHeading,
    crossSellTeeSubheading:
      row.cross_sell_tee_subheading !== undefined && row.cross_sell_tee_subheading !== null
        ? String(row.cross_sell_tee_subheading).trim()
        : DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellTeeSubheading,
    crossSellDenimHeading:
      String(row.cross_sell_denim_heading || "").trim() ||
      DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellDenimHeading,
    crossSellDenimSubheading:
      row.cross_sell_denim_subheading !== undefined && row.cross_sell_denim_subheading !== null
        ? String(row.cross_sell_denim_subheading).trim()
        : DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellDenimSubheading,
    crossSellBothHeading:
      String(row.cross_sell_both_heading || "").trim() ||
      DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellBothHeading,
    crossSellBothSubheading:
      row.cross_sell_both_subheading !== undefined && row.cross_sell_both_subheading !== null
        ? String(row.cross_sell_both_subheading).trim()
        : DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellBothSubheading,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
    updatedBy: row.updated_by ? String(row.updated_by) : null,
  };
}

function mapRuleRow(row: any): BagCategoryRule {
  return {
    id: String(row.id),
    name: String(row.name || ""),
    triggerCategorySlugs: parseJsonStringArray(row.trigger_category_slugs),
    triggerKeywords: parseJsonStringArray(row.trigger_keywords),
    targetCategorySlugs: parseJsonStringArray(row.target_category_slugs),
    targetKeywords: parseJsonStringArray(row.target_keywords),
    heading: String(row.heading || ""),
    subheading: String(row.subheading || ""),
    priority: Number(row.priority ?? 10),
    isActive: coerceBool(row.is_active, true),
    createdAt: row.created_at ? String(row.created_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
    updatedBy: row.updated_by ? String(row.updated_by) : null,
  };
}

export async function ensureRecommendationsSchema(sqlInstance?: any): Promise<void> {
  if (_recSchemaEnsured && !sqlInstance) return;
  try {
    await ensureDbSchema();
    const sql = sqlInstance || getSql();
    const probe = await sql`
      SELECT 1 FROM bag_recommendation_settings WHERE id = 'default' LIMIT 1
    `.catch(() => []);
    if (probe && probe.length > 0) {
      _recSchemaEnsured = true;
      return;
    }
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
    _recSchemaEnsured = true;
  } catch (err) {
    console.warn("[Recommendations] Schema ensure warning:", err);
  }
}

export async function getRecommendationSettingsCached(
  sqlInstance?: any,
): Promise<BagRecommendationSettings> {
  if (_recSettingsCache && Date.now() - _recSettingsCache.timestamp < REC_CACHE_TTL_MS) {
    return mapSettingsRow(_recSettingsCache.row);
  }
  await ensureRecommendationsSchema(sqlInstance);
  const sql = sqlInstance || getSql();
  try {
    const rows = await sql`SELECT * FROM bag_recommendation_settings WHERE id = 'default' LIMIT 1`;
    const row = rows?.[0] || null;
    _recSettingsCache = { row, timestamp: Date.now() };
    return mapSettingsRow(row);
  } catch {
    return { ...DEFAULT_BAG_RECOMMENDATION_SETTINGS };
  }
}

export async function getAllBagCategoryRulesCached(sqlInstance?: any): Promise<BagCategoryRule[]> {
  if (_recRulesCache && Date.now() - _recRulesCache.timestamp < REC_CACHE_TTL_MS) {
    return _recRulesCache.rows.map(mapRuleRow);
  }
  await ensureRecommendationsSchema(sqlInstance);
  const sql = sqlInstance || getSql();
  try {
    const rows = await sql`
      SELECT * FROM bag_category_rules
      ORDER BY priority ASC, created_at ASC
    `;
    _recRulesCache = { rows: (rows || []) as any[], timestamp: Date.now() };
    return ((rows || []) as any[]).map(mapRuleRow);
  } catch {
    return [];
  }
}

export async function getActiveBagCategoryRulesCached(
  sqlInstance?: any,
): Promise<BagCategoryRule[]> {
  const all = await getAllBagCategoryRulesCached(sqlInstance);
  return all.filter((r) => r.isActive);
}

async function getProductSalesMapCached(sqlInstance?: any): Promise<Map<string, number>> {
  if (_salesRankCache && Date.now() - _salesRankCache.timestamp < REC_CACHE_TTL_MS) {
    return _salesRankCache.map;
  }
  const map = new Map<string, number>();
  const sql = sqlInstance || getSql();
  try {
    const rows = await sql`
      SELECT oi.product_id, SUM(oi.quantity) AS sold_qty
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.deleted_at IS NULL
        AND o.status NOT IN ('Cancelled', 'Returned', 'Refunded')
      GROUP BY oi.product_id
    `;
    for (const r of (rows || []) as any[]) {
      if (r.product_id) {
        map.set(String(r.product_id), Number(r.sold_qty || 0));
      }
    }
  } catch {
    /* graceful empty map if no orders yet */
  }
  _salesRankCache = { map, timestamp: Date.now() };
  return map;
}

function isProductEligibleForRecommendation(product: CatalogProduct): boolean {
  const n = product?.node;
  if (!n || !n.id) return false;
  if (Number(n.available || 0) <= 0) return false;
  const variants = n.variants?.edges || [];
  if (variants.length === 0) return false;
  return variants.some((v) => v.node.availableForSale && Number(v.node.available || 0) > 0);
}

interface ProductSignalTokens {
  slugs: Set<string>;
  textTokens: string[];
  primaryCategorySlug: string;
}

function buildProductSignalTokens(node: CatalogProductNode): ProductSignalTokens {
  const slugs = new Set<string>();
  const textParts: string[] = [];

  const addVal = (raw?: string | null) => {
    if (!raw || !String(raw).trim()) return;
    const str = String(raw).trim();
    textParts.push(str.toLowerCase());
    const slug = slugifyToken(str);
    if (slug) slugs.add(slug);
  };

  addVal(node.productType);
  addVal(node.subcategory);
  addVal(node.collection);
  addVal(node.fit);
  addVal(node.productionType);
  for (const tag of node.tags || []) addVal(tag);

  // Also include title terms for fallback keyword checks
  if (node.title) textParts.push(node.title.toLowerCase());

  // Waist size indicator helps distinguish denim bottoms even when tags are sparse
  const sizeOption = node.options?.find((o) => o.name.toLowerCase() === "size");
  if (sizeOption?.values?.some((v) => ["28", "30", "32", "34", "36"].includes(v.trim()))) {
    textParts.push("waist-sized denim");
    if (!node.productType?.toLowerCase().includes("tee")) {
      slugs.add("denim");
    }
  }

  return {
    slugs,
    textTokens: textParts,
    primaryCategorySlug: slugifyToken(node.productType || ""),
  };
}

function matchesRuleSide(
  sig: ProductSignalTokens,
  targetSlugs: string[],
  targetKeywords: string[],
): boolean {
  const normSlugs = targetSlugs.map(slugifyToken).filter(Boolean);
  for (const s of normSlugs) {
    if (sig.slugs.has(s)) return true;
  }
  const combinedText = sig.textTokens.join(" ");
  for (const kw of targetKeywords) {
    const cleanKw = String(kw || "")
      .trim()
      .toLowerCase();
    if (!cleanKw) continue;
    if (combinedText.includes(cleanKw)) return true;
  }
  return false;
}

const DEFAULT_DENIM_SLUGS = ["denim", "jeans", "bottomwear"];
const DEFAULT_DENIM_KEYWORDS = ["denim", "jeans", "cargo", "wide-leg", "baggy jeans"];
const DEFAULT_TEE_SLUGS = [
  "classic-tees",
  "essential-tees",
  "heavyweight-tees",
  "oversized-tees",
  "printed-tees",
  "embroidered-tees",
  "t-shirts",
  "tees",
  "graphic-tees",
];
const DEFAULT_TEE_KEYWORDS = ["tee", "t-shirt", "tshirt", "embroidered", "oversized tee"];

function detectBagSignals(
  item: BagItemClassificationInput,
  catalogByKey: Map<string, CatalogProductNode>,
): ProductSignalTokens {
  const lookup =
    (item.productId ? catalogByKey.get(String(item.productId).toLowerCase()) : undefined) ||
    (item.productHandle ? catalogByKey.get(String(item.productHandle).toLowerCase()) : undefined);

  if (lookup) {
    return buildProductSignalTokens(lookup);
  }

  // Fallback classification directly from cart item attributes when product isn't in cache
  const slugs = new Set<string>();
  const textParts: string[] = [];
  if (item.productType) {
    textParts.push(item.productType.toLowerCase());
    slugs.add(slugifyToken(item.productType));
  }
  if (item.productTitle) {
    textParts.push(item.productTitle.toLowerCase());
  }
  if (item.productHandle) {
    textParts.push(item.productHandle.toLowerCase());
    slugs.add(slugifyToken(item.productHandle));
  }
  const sizeVal = item.selectedOptions?.find((o) => o.name.toLowerCase() === "size")?.value;
  if (sizeVal && ["28", "30", "32", "34", "36"].includes(sizeVal.trim())) {
    textParts.push("waist-sized denim");
    slugs.add("denim");
  }
  return {
    slugs,
    textTokens: textParts,
    primaryCategorySlug: slugifyToken(item.productType || ""),
  };
}

function isDenimSignal(sig: ProductSignalTokens): boolean {
  return matchesRuleSide(sig, DEFAULT_DENIM_SLUGS, DEFAULT_DENIM_KEYWORDS);
}

function isTeeSignal(sig: ProductSignalTokens): boolean {
  if (isDenimSignal(sig) && !sig.primaryCategorySlug.includes("tee")) {
    return false;
  }
  return matchesRuleSide(sig, DEFAULT_TEE_SLUGS, DEFAULT_TEE_KEYWORDS);
}

function scoreProduct(
  product: CatalogProduct,
  salesMap: Map<string, number>,
  mode: EmptyBagPriority,
): number {
  const n = product.node;
  const sold = salesMap.get(n.id) || 0;
  const createdMs = n.createdAt ? new Date(n.createdAt).getTime() : 0;
  const ageDays = createdMs > 0 ? Math.max(0, (Date.now() - createdMs) / 86_400_000) : 90;
  const recencyScore = Math.max(0, 30 - ageDays) * 0.6;

  if (mode === "featured") {
    return (
      (n.isFeatured ? 100 : 0) + (n.isBestSeller ? 30 : 0) + Math.min(40, sold * 6) + recencyScore
    );
  }
  if (mode === "best_sellers") {
    return sold * 20 + (n.isBestSeller ? 60 : 0) + (n.isFeatured ? 20 : 0) + recencyScore;
  }
  if (mode === "new_arrivals") {
    return createdMs / 1e9 + (n.isFeatured ? 15 : 0) + (n.isLimitedEdition ? 10 : 0);
  }

  // "balanced" mixes featured, sales, best sellers, and new arrivals cleanly
  return (
    (n.isFeatured ? 45 : 0) +
    (n.isBestSeller ? 35 : 0) +
    (n.isLimitedEdition ? 15 : 0) +
    Math.min(45, sold * 8) +
    recencyScore
  );
}

function rankProducts(
  candidates: CatalogProduct[],
  salesMap: Map<string, number>,
  priority: EmptyBagPriority,
  maxProducts: number,
  interleaveTeeAndDenim = false,
): CatalogProduct[] {
  const sorted = [...candidates].sort((a, b) => {
    const diff = scoreProduct(b, salesMap, priority) - scoreProduct(a, salesMap, priority);
    if (Math.abs(diff) > 0.001) return diff;
    return a.node.title.localeCompare(b.node.title);
  });

  if (!interleaveTeeAndDenim || sorted.length <= 2) {
    return sorted.slice(0, maxProducts);
  }

  // Ensure empty bag "balanced" mode surfaces diversity (featured, tees, denim, new arrivals)
  const tees: CatalogProduct[] = [];
  const denims: CatalogProduct[] = [];
  const others: CatalogProduct[] = [];

  for (const p of sorted) {
    const sig = buildProductSignalTokens(p.node);
    if (isDenimSignal(sig)) denims.push(p);
    else if (isTeeSignal(sig)) tees.push(p);
    else others.push(p);
  }

  const blended: CatalogProduct[] = [];
  const maxLen = Math.max(tees.length, denims.length, others.length);
  for (let i = 0; i < maxLen && blended.length < maxProducts; i++) {
    if (tees[i] && blended.length < maxProducts) blended.push(tees[i]);
    if (denims[i] && blended.length < maxProducts) blended.push(denims[i]);
    if (others[i] && blended.length < maxProducts) blended.push(others[i]);
  }
  return blended.slice(0, maxProducts);
}

export async function getSmartBagRecommendationsCore(params: {
  bagItems: BagItemClassificationInput[];
  sqlInstance?: any;
  catalogOverride?: CatalogProduct[];
}): Promise<SmartBagRecommendationsResponse> {
  const sql = params.sqlInstance || getSql();
  const [settings, allRules, allPublished, salesMap] = await Promise.all([
    getRecommendationSettingsCached(sql),
    getAllBagCategoryRulesCached(sql),
    params.catalogOverride ? Promise.resolve(params.catalogOverride) : getPublishedProducts(250),
    getProductSalesMapCached(sql),
  ]);
  const activeRules = allRules.filter((r) => r.isActive);

  const bagItems = Array.isArray(params.bagItems) ? params.bagItems : [];

  // Index all published products by lowercase id and handle for lookup and dedupe
  const catalogByKey = new Map<string, CatalogProductNode>();
  const eligibleProducts: CatalogProduct[] = [];
  const seenEligibleIds = new Set<string>();

  const bagExcludeKeys = new Set<string>();
  for (const item of bagItems) {
    if (item.productId) bagExcludeKeys.add(String(item.productId).toLowerCase());
    if (item.productHandle) bagExcludeKeys.add(String(item.productHandle).toLowerCase());
  }

  for (const prod of allPublished) {
    const idLow = String(prod.node.id).toLowerCase();
    const handleLow = String(prod.node.handle || "").toLowerCase();
    catalogByKey.set(idLow, prod.node);
    if (handleLow) catalogByKey.set(handleLow, prod.node);

    if (!isProductEligibleForRecommendation(prod)) continue;
    if (bagExcludeKeys.has(idLow) || (handleLow && bagExcludeKeys.has(handleLow))) continue;
    if (seenEligibleIds.has(idLow)) continue;
    seenEligibleIds.add(idLow);
    eligibleProducts.push(prod);
  }

  const maxProducts = settings.maxProducts;

  // Scenario 0: Empty Bag
  if (bagItems.length === 0) {
    if (!settings.enableEmptyBagRecommendations || eligibleProducts.length === 0) {
      return {
        hidden: true,
        contextType: "empty_bag",
        heading: settings.emptyBagHeading,
        subheading: settings.emptyBagSubheading,
        enableQuickAdd: settings.enableQuickAdd,
        usedFallback: false,
        matchedRuleName: null,
        products: [],
      };
    }

    let picked: CatalogProduct[] = [];
    if (settings.emptyBagMode === "manual" && settings.manualEmptyProductIds.length > 0) {
      const manualIdSet = settings.manualEmptyProductIds.map((x) => x.toLowerCase());
      for (const wantedKey of manualIdSet) {
        const match = eligibleProducts.find(
          (p) => p.node.id.toLowerCase() === wantedKey || p.node.handle.toLowerCase() === wantedKey,
        );
        if (match) picked.push(match);
        if (picked.length >= maxProducts) break;
      }
    }

    if (picked.length === 0) {
      picked = rankProducts(
        eligibleProducts,
        salesMap,
        settings.emptyBagPriority,
        maxProducts,
        settings.emptyBagPriority === "balanced",
      );
    }

    return {
      hidden: picked.length === 0,
      contextType: "empty_bag",
      heading: settings.emptyBagHeading,
      subheading: settings.emptyBagSubheading,
      enableQuickAdd: settings.enableQuickAdd,
      usedFallback: false,
      matchedRuleName: null,
      products: picked,
    };
  }

  // Non-Empty Bag Scenarios
  if (!settings.enableCrossSelling || eligibleProducts.length === 0) {
    return {
      hidden: true,
      contextType: "mixed_cross_sell",
      heading: settings.crossSellBothHeading,
      subheading: settings.crossSellBothSubheading,
      enableQuickAdd: settings.enableQuickAdd,
      usedFallback: false,
      matchedRuleName: null,
      products: [],
    };
  }

  const bagSignals = bagItems.map((item) => detectBagSignals(item, catalogByKey));
  const bagHasTee = bagSignals.some(isTeeSignal);
  const bagHasDenim = bagSignals.some(isDenimSignal);
  const bagCategorySlugs = new Set(bagSignals.map((s) => s.primaryCategorySlug).filter(Boolean));

  // Build reusable signals map for eligible candidates
  const candidateSignals = new Map<string, ProductSignalTokens>();
  for (const cand of eligibleProducts) {
    candidateSignals.set(cand.node.id, buildProductSignalTokens(cand.node));
  }

  // 1. Check custom admin-defined rules first (sorted by priority ASC) OR built-in Tee/Denim rules
  const customRules = activeRules.filter(
    (r) => r.id !== "rule_tees_to_denim" && r.id !== "rule_denim_to_tees",
  );
  const teesToDenimRule = activeRules.find((r) => r.id === "rule_tees_to_denim") || null;
  const denimToTeesRule = activeRules.find((r) => r.id === "rule_denim_to_tees") || null;

  for (const rule of customRules) {
    const bagTriggersRule = bagSignals.some((sig) =>
      matchesRuleSide(sig, rule.triggerCategorySlugs, rule.triggerKeywords),
    );
    const bagAlreadyHasTarget = bagSignals.some((sig) =>
      matchesRuleSide(sig, rule.targetCategorySlugs, rule.targetKeywords),
    );
    if (bagTriggersRule && !bagAlreadyHasTarget) {
      const ruleMatches = eligibleProducts.filter((cand) =>
        matchesRuleSide(
          candidateSignals.get(cand.node.id)!,
          rule.targetCategorySlugs,
          rule.targetKeywords,
        ),
      );
      if (ruleMatches.length > 0) {
        return {
          hidden: false,
          contextType: "custom_rule",
          heading: rule.heading || settings.crossSellBothHeading,
          subheading: rule.subheading || settings.crossSellBothSubheading,
          enableQuickAdd: settings.enableQuickAdd,
          usedFallback: false,
          matchedRuleName: rule.name,
          products: rankProducts(ruleMatches, salesMap, "balanced", maxProducts),
        };
      }
    }
  }

  // Scenario 1: Bag has T-Shirt(s) (and NO Denim) -> recommend Denim
  const teesRuleExplicitlyDisabled =
    allRules.find((r) => r.id === "rule_tees_to_denim")?.isActive === false;
  if (bagHasTee && !bagHasDenim && !teesRuleExplicitlyDisabled) {
    const targetSlugs = teesToDenimRule?.targetCategorySlugs.length
      ? teesToDenimRule.targetCategorySlugs
      : DEFAULT_DENIM_SLUGS;
    const targetKeywords = teesToDenimRule?.targetKeywords.length
      ? teesToDenimRule.targetKeywords
      : DEFAULT_DENIM_KEYWORDS;

    const denimCandidates = eligibleProducts.filter((cand) => {
      const sig = candidateSignals.get(cand.node.id)!;
      return teesToDenimRule
        ? matchesRuleSide(sig, targetSlugs, targetKeywords)
        : isDenimSignal(sig);
    });

    if (denimCandidates.length > 0) {
      return {
        hidden: false,
        contextType: "tee_cross_sell",
        heading: settings.crossSellTeeHeading,
        subheading: settings.crossSellTeeSubheading,
        enableQuickAdd: settings.enableQuickAdd,
        usedFallback: false,
        matchedRuleName: teesToDenimRule?.name || "T-Shirts -> Denim",
        products: rankProducts(denimCandidates, salesMap, "balanced", maxProducts),
      };
    }

    // Fallback when 0 eligible denim products exist
    const fallbackPicks = rankProducts(eligibleProducts, salesMap, "balanced", maxProducts);
    return {
      hidden: fallbackPicks.length === 0,
      contextType: "fallback",
      heading: "More Fits You'll Love",
      subheading: "Popular picks from the drop.",
      enableQuickAdd: settings.enableQuickAdd,
      usedFallback: true,
      matchedRuleName: null,
      products: fallbackPicks,
    };
  }

  // Scenario 2: Bag has Denim (and NO T-Shirt) -> recommend T-Shirts
  const denimRuleExplicitlyDisabled =
    allRules.find((r) => r.id === "rule_denim_to_tees")?.isActive === false;
  if (bagHasDenim && !bagHasTee && !denimRuleExplicitlyDisabled) {
    const targetSlugs = denimToTeesRule?.targetCategorySlugs.length
      ? denimToTeesRule.targetCategorySlugs
      : DEFAULT_TEE_SLUGS;
    const targetKeywords = denimToTeesRule?.targetKeywords.length
      ? denimToTeesRule.targetKeywords
      : DEFAULT_TEE_KEYWORDS;

    const teeCandidates = eligibleProducts.filter((cand) => {
      const sig = candidateSignals.get(cand.node.id)!;
      if (isDenimSignal(sig) && !sig.primaryCategorySlug.includes("tee")) return false;
      return denimToTeesRule ? matchesRuleSide(sig, targetSlugs, targetKeywords) : isTeeSignal(sig);
    });

    if (teeCandidates.length > 0) {
      return {
        hidden: false,
        contextType: "denim_cross_sell",
        heading: settings.crossSellDenimHeading,
        subheading: settings.crossSellDenimSubheading,
        enableQuickAdd: settings.enableQuickAdd,
        usedFallback: false,
        matchedRuleName: denimToTeesRule?.name || "Denim -> T-Shirts",
        products: rankProducts(teeCandidates, salesMap, "balanced", maxProducts),
      };
    }

    const fallbackPicks = rankProducts(eligibleProducts, salesMap, "balanced", maxProducts);
    return {
      hidden: fallbackPicks.length === 0,
      contextType: "fallback",
      heading: "More Fits You'll Love",
      subheading: "Popular picks from the drop.",
      enableQuickAdd: settings.enableQuickAdd,
      usedFallback: true,
      matchedRuleName: null,
      products: fallbackPicks,
    };
  }

  // Scenario 3: Bag has BOTH T-Shirt & Denim (or custom other categories)
  // Prioritize products in complementary categories/styles not yet represented in the bag
  const distinctCategoryCandidates = eligibleProducts.filter((cand) => {
    const sig = candidateSignals.get(cand.node.id)!;
    return !sig.primaryCategorySlug || !bagCategorySlugs.has(sig.primaryCategorySlug);
  });

  const pool =
    distinctCategoryCandidates.length > 0 ? distinctCategoryCandidates : eligibleProducts;
  const picks = rankProducts(pool, salesMap, "balanced", maxProducts);

  return {
    hidden: picks.length === 0,
    contextType: "mixed_cross_sell",
    heading: settings.crossSellBothHeading,
    subheading: settings.crossSellBothSubheading,
    enableQuickAdd: settings.enableQuickAdd,
    usedFallback: distinctCategoryCandidates.length === 0 && picks.length > 0,
    matchedRuleName: null,
    products: picks,
  };
}

export const getSmartBagRecommendations = createServerFn({ method: "POST" })
  .inputValidator((d: { bagItems: BagItemClassificationInput[] }) => ({
    bagItems: Array.isArray(d?.bagItems)
      ? d.bagItems.slice(0, 50).map((item) => ({
          productId: item?.productId ? String(item.productId).slice(0, 120) : null,
          productHandle: item?.productHandle ? String(item.productHandle).slice(0, 200) : null,
          productTitle: item?.productTitle ? String(item.productTitle).slice(0, 200) : null,
          productType: item?.productType ? String(item.productType).slice(0, 120) : null,
          selectedOptions: Array.isArray(item?.selectedOptions)
            ? item.selectedOptions.map((o) => ({
                name: String(o?.name || "").slice(0, 40),
                value: String(o?.value || "").slice(0, 40),
              }))
            : [],
        }))
      : [],
  }))
  .handler(async ({ data }): Promise<SmartBagRecommendationsResponse> => {
    return getSmartBagRecommendationsCore({ bagItems: data.bagItems });
  });

export type RecommendationEventType =
  "impression" | "click" | "quick_add_click" | "added_to_cart" | "purchased";

export async function trackRecommendationEventCore(
  params: {
    eventType: RecommendationEventType;
    contextType: RecommendationContextType;
    productId?: string | null;
    variantId?: string | null;
    orderId?: string | null;
    sessionId?: string | null;
    revenueAmount?: number;
    quantity?: number;
    deviceType?: "mobile" | "desktop";
  },
  sqlInstance?: any,
): Promise<{ ok: boolean }> {
  const sql = sqlInstance || getSql();
  await ensureRecommendationsSchema(sql);
  const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await sql`
    INSERT INTO recommendation_events (
      id, event_type, context_type, product_id, variant_id, order_id,
      session_id, revenue_amount, quantity, device_type, created_at
    ) VALUES (
      ${id},
      ${params.eventType},
      ${params.contextType},
      ${params.productId ? String(params.productId).slice(0, 120) : null},
      ${params.variantId ? String(params.variantId).slice(0, 160) : null},
      ${params.orderId ? String(params.orderId).slice(0, 120) : null},
      ${params.sessionId ? String(params.sessionId).slice(0, 80) : null},
      ${Math.max(0, Number(params.revenueAmount || 0))},
      ${Math.max(1, Math.round(Number(params.quantity || 1)))},
      ${params.deviceType === "mobile" ? "mobile" : "desktop"},
      NOW()
    )
  `;
  return { ok: true };
}

export async function recordOrderRecommendationPurchases(params: {
  orderId: string;
  sqlInstance?: any;
}): Promise<void> {
  const sql = params.sqlInstance || getSql();
  try {
    await ensureRecommendationsSchema(sql);
    // Avoid duplicate purchase attribution if both client verify and Razorpay webhook fire
    const existing = await sql`
      SELECT id FROM recommendation_events
      WHERE order_id = ${params.orderId} AND event_type = 'purchased'
      LIMIT 1
    `;
    if (existing && existing.length > 0) return;

    const recItems = await sql`
      SELECT product_id, quantity, price, subtotal, recommended_source
      FROM order_items
      WHERE order_id = ${params.orderId} AND recommended_source IS NOT NULL
    `;
    for (const item of (recItems || []) as any[]) {
      const source = String(item.recommended_source || "empty_bag") as RecommendationContextType;
      const rev = Number(item.subtotal ?? Number(item.price || 0) * Number(item.quantity || 1));
      await trackRecommendationEventCore(
        {
          eventType: "purchased",
          contextType: source,
          productId: item.product_id ? String(item.product_id) : null,
          orderId: params.orderId,
          revenueAmount: rev,
          quantity: Number(item.quantity || 1),
        },
        sql,
      );
    }
    invalidateRecommendationCache();
  } catch (err) {
    console.warn("[Recommendations] Failed to record order attribution:", err);
  }
}

export const trackRecommendationEvent = createServerFn({ method: "POST" })
  .inputValidator(
    (d: {
      eventType: "impression" | "click" | "quick_add_click" | "added_to_cart";
      contextType?: RecommendationContextType;
      productId?: string | null;
      variantId?: string | null;
      sessionId?: string | null;
      revenueAmount?: number;
      quantity?: number;
      deviceType?: "mobile" | "desktop";
    }) => {
      const allowed: Array<"impression" | "click" | "quick_add_click" | "added_to_cart"> = [
        "impression",
        "click",
        "quick_add_click",
        "added_to_cart",
      ];
      const ev = allowed.includes(d?.eventType) ? d.eventType : "impression";
      return {
        eventType: ev,
        contextType: (d?.contextType || "empty_bag") as RecommendationContextType,
        productId: d?.productId ? String(d.productId) : null,
        variantId: d?.variantId ? String(d.variantId) : null,
        sessionId: d?.sessionId ? String(d.sessionId) : null,
        revenueAmount: Number(d?.revenueAmount || 0),
        quantity: Number(d?.quantity || 1),
        deviceType: (d?.deviceType === "mobile" ? "mobile" : "desktop") as "mobile" | "desktop",
      };
    },
  )
  .handler(async ({ data }) => {
    try {
      return await trackRecommendationEventCore(data);
    } catch {
      return { ok: false };
    }
  });

export const adminGetRecommendationSettings = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<BagRecommendationSettings> => {
    await assertAdmin(context as any, "marketing", "view");
    return getRecommendationSettingsCached();
  });

export async function adminSaveRecommendationSettingsCore(params: {
  data: SaveBagRecommendationSettingsInput;
  adminEmail: string;
  context?: any;
  sqlInstance?: any;
}): Promise<BagRecommendationSettings> {
  const sql = params.sqlInstance || getSql();
  await ensureRecommendationsSchema(sql);
  const { data, adminEmail } = params;

  const maxProducts = Math.max(2, Math.min(16, Math.round(Number(data.maxProducts) || 8)));
  const manualIds = Array.from(
    new Set((data.manualEmptyProductIds || []).map((x) => String(x).trim()).filter(Boolean)),
  ).slice(0, 24);
  const emptyBagMode: EmptyBagMode = data.emptyBagMode === "manual" ? "manual" : "auto";
  const emptyBagPriority: EmptyBagPriority =
    data.emptyBagPriority === "featured" ||
    data.emptyBagPriority === "best_sellers" ||
    data.emptyBagPriority === "new_arrivals"
      ? data.emptyBagPriority
      : "balanced";

  const crossSellTeeHeading =
    String(data.crossSellTeeHeading || "")
      .trim()
      .slice(0, 120) || DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellTeeHeading;
  const crossSellTeeSubheading = String(data.crossSellTeeSubheading || "")
    .trim()
    .slice(0, 200);
  const crossSellDenimHeading =
    String(data.crossSellDenimHeading || "")
      .trim()
      .slice(0, 120) || DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellDenimHeading;
  const crossSellDenimSubheading = String(data.crossSellDenimSubheading || "")
    .trim()
    .slice(0, 200);

  await sql`
    INSERT INTO bag_recommendation_settings (
      id, enable_empty_bag_recommendations, enable_cross_selling,
      empty_bag_heading, empty_bag_subheading, empty_bag_mode, empty_bag_priority,
      manual_empty_product_ids, max_products, enable_quick_add,
      cross_sell_tee_heading, cross_sell_tee_subheading,
      cross_sell_denim_heading, cross_sell_denim_subheading,
      cross_sell_both_heading, cross_sell_both_subheading,
      updated_at, updated_by
    ) VALUES (
      'default',
      ${data.enableEmptyBagRecommendations ? 1 : 0},
      ${data.enableCrossSelling ? 1 : 0},
      ${
        String(data.emptyBagHeading || "")
          .trim()
          .slice(0, 120) || DEFAULT_BAG_RECOMMENDATION_SETTINGS.emptyBagHeading
      },
      ${String(data.emptyBagSubheading || "")
        .trim()
        .slice(0, 200)},
      ${emptyBagMode},
      ${emptyBagPriority},
      ${JSON.stringify(manualIds)},
      ${maxProducts},
      ${data.enableQuickAdd ? 1 : 0},
      ${crossSellTeeHeading},
      ${crossSellTeeSubheading},
      ${crossSellDenimHeading},
      ${crossSellDenimSubheading},
      ${
        String(data.crossSellBothHeading || "")
          .trim()
          .slice(0, 120) || DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellBothHeading
      },
      ${String(data.crossSellBothSubheading || "")
        .trim()
        .slice(0, 200)},
      NOW(),
      ${adminEmail}
    )
    ON CONFLICT (id) DO UPDATE SET
      enable_empty_bag_recommendations = EXCLUDED.enable_empty_bag_recommendations,
      enable_cross_selling = EXCLUDED.enable_cross_selling,
      empty_bag_heading = EXCLUDED.empty_bag_heading,
      empty_bag_subheading = EXCLUDED.empty_bag_subheading,
      empty_bag_mode = EXCLUDED.empty_bag_mode,
      empty_bag_priority = EXCLUDED.empty_bag_priority,
      manual_empty_product_ids = EXCLUDED.manual_empty_product_ids,
      max_products = EXCLUDED.max_products,
      enable_quick_add = EXCLUDED.enable_quick_add,
      cross_sell_tee_heading = EXCLUDED.cross_sell_tee_heading,
      cross_sell_tee_subheading = EXCLUDED.cross_sell_tee_subheading,
      cross_sell_denim_heading = EXCLUDED.cross_sell_denim_heading,
      cross_sell_denim_subheading = EXCLUDED.cross_sell_denim_subheading,
      cross_sell_both_heading = EXCLUDED.cross_sell_both_heading,
      cross_sell_both_subheading = EXCLUDED.cross_sell_both_subheading,
      updated_at = NOW(),
      updated_by = EXCLUDED.updated_by
  `;

  invalidateRecommendationCache();
  if (params.context) {
    await logAudit(
      params.context,
      "recommendations.save_settings",
      "bag_recommendation_settings",
      "default",
      {
        emptyBagMode,
        emptyBagPriority,
        maxProducts,
      },
    ).catch(() => {});
  }
  return getRecommendationSettingsCached(sql);
}

export const adminSaveRecommendationSettings = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: SaveBagRecommendationSettingsInput) => d)
  .handler(async ({ data, context }): Promise<BagRecommendationSettings> => {
    await assertAdmin(context as any, "marketing", "edit");
    const authCtx = context as any;
    return adminSaveRecommendationSettingsCore({
      data,
      adminEmail: authCtx?.user?.email || "Admin",
      context,
    });
  });

export const adminListCategoryRules = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<BagCategoryRule[]> => {
    await assertAdmin(context as any, "marketing", "view");
    await ensureRecommendationsSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT * FROM bag_category_rules
      ORDER BY priority ASC, created_at ASC
    `;
    return ((rows || []) as any[]).map(mapRuleRow);
  });

export async function adminSaveCategoryRuleCore(params: {
  data: SaveBagCategoryRuleInput;
  adminEmail: string;
  context?: any;
  sqlInstance?: any;
}): Promise<BagCategoryRule[]> {
  const sql = params.sqlInstance || getSql();
  await ensureRecommendationsSchema(sql);
  const { data, adminEmail } = params;
  const id = data.id?.trim() || `rule_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const name = String(data.name || "")
    .trim()
    .slice(0, 120);
  if (!name) throw new Error("Rule name is required.");

  const heading =
    String(data.heading || "")
      .trim()
      .slice(0, 120) || name;
  const subheading = String(data.subheading || "")
    .trim()
    .slice(0, 200);
  const priority = Math.max(1, Math.min(999, Math.round(Number(data.priority ?? 30))));
  const triggerSlugs = (data.triggerCategorySlugs || []).map(slugifyToken).filter(Boolean);
  const triggerKeywords = (data.triggerKeywords || [])
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  const targetSlugs = (data.targetCategorySlugs || []).map(slugifyToken).filter(Boolean);
  const targetKeywords = (data.targetKeywords || [])
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

  if (triggerSlugs.length === 0 && triggerKeywords.length === 0) {
    throw new Error("Select at least one trigger category or keyword.");
  }
  if (targetSlugs.length === 0 && targetKeywords.length === 0) {
    throw new Error("Select at least one target recommendation category or keyword.");
  }

  await sql`
    INSERT INTO bag_category_rules (
      id, name, trigger_category_slugs, trigger_keywords,
      target_category_slugs, target_keywords, heading, subheading,
      priority, is_active, created_at, updated_at, updated_by
    ) VALUES (
      ${id}, ${name}, ${JSON.stringify(triggerSlugs)}, ${JSON.stringify(triggerKeywords)},
      ${JSON.stringify(targetSlugs)}, ${JSON.stringify(targetKeywords)}, ${heading}, ${subheading},
      ${priority}, ${data.isActive !== false ? 1 : 0}, NOW(), NOW(), ${adminEmail}
    )
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      trigger_category_slugs = EXCLUDED.trigger_category_slugs,
      trigger_keywords = EXCLUDED.trigger_keywords,
      target_category_slugs = EXCLUDED.target_category_slugs,
      target_keywords = EXCLUDED.target_keywords,
      heading = EXCLUDED.heading,
      subheading = EXCLUDED.subheading,
      priority = EXCLUDED.priority,
      is_active = EXCLUDED.is_active,
      updated_at = NOW(),
      updated_by = EXCLUDED.updated_by
  `;

  invalidateRecommendationCache();
  if (params.context) {
    await logAudit(params.context, "recommendations.save_rule", "bag_category_rules", id, {
      name,
      priority,
    }).catch(() => {});
  }

  const rows = await sql`
    SELECT * FROM bag_category_rules ORDER BY priority ASC, created_at ASC
  `;
  return ((rows || []) as any[]).map(mapRuleRow);
}

export const adminSaveCategoryRule = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: SaveBagCategoryRuleInput) => d)
  .handler(async ({ data, context }): Promise<BagCategoryRule[]> => {
    await assertAdmin(context as any, "marketing", "edit");
    const authCtx = context as any;
    return adminSaveCategoryRuleCore({
      data,
      adminEmail: authCtx?.user?.email || "Admin",
      context,
    });
  });

export const adminDeleteCategoryRule = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d.id || "").trim() }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "marketing", "delete");
    await ensureRecommendationsSchema();
    const sql = getSql();
    await sql`DELETE FROM bag_category_rules WHERE id = ${data.id}`;
    invalidateRecommendationCache();
    await logAudit(
      context as any,
      "recommendations.delete_rule",
      "bag_category_rules",
      data.id,
      {},
    ).catch(() => {});
    return { ok: true };
  });

export const adminListAvailableCategoriesForRules = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context as any, "marketing", "view");
    const sql = getSql();
    try {
      const rows = await sql`
        SELECT id, name, slug, department, is_active
        FROM categories
        WHERE is_active = 1
        ORDER BY display_order ASC, name ASC
      `;
      return ((rows || []) as any[]).map((r) => ({
        id: String(r.id),
        name: String(r.name),
        slug: String(r.slug),
        department: String(r.department || "unisex"),
      }));
    } catch {
      return [];
    }
  });

export async function adminGetRecommendationAnalyticsCore(
  sqlInstance?: any,
): Promise<RecommendationAnalyticsSummary> {
  const sql = sqlInstance || getSql();
  await ensureRecommendationsSchema(sql);

  let impressions = 0;
  let clicks = 0;
  let quickAddClicks = 0;
  let cartAdditions = 0;

  try {
    const counts = await sql`
      SELECT event_type, COUNT(*) AS count
      FROM recommendation_events
      GROUP BY event_type
    `;
    for (const row of (counts || []) as any[]) {
      const c = Number(row.count || 0);
      if (row.event_type === "impression") impressions = c;
      else if (row.event_type === "click") clicks = c;
      else if (row.event_type === "quick_add_click") quickAddClicks = c;
      else if (row.event_type === "added_to_cart") cartAdditions = c;
    }
  } catch {
    /* ignore */
  }

  let ordersWithRecommendedProducts = 0;
  let revenueFromRecommendedProducts = 0;

  try {
    const ordStats = await sql`
      SELECT COUNT(DISTINCT oi.order_id) AS order_count,
             COALESCE(SUM(oi.subtotal), 0) AS attributed_revenue
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE oi.recommended_source IS NOT NULL
        AND o.deleted_at IS NULL
        AND o.status NOT IN ('Cancelled', 'Returned', 'Refunded')
    `;
    ordersWithRecommendedProducts = Number((ordStats?.[0] as any)?.order_count || 0);
    revenueFromRecommendedProducts = Number((ordStats?.[0] as any)?.attributed_revenue || 0);
  } catch {
    ordersWithRecommendedProducts = 0;
    revenueFromRecommendedProducts = 0;
  }

  let topProducts: RecommendationAnalyticsProductRow[] = [];
  try {
    const [prodStats, allProds] = await Promise.all([
      sql`
        SELECT product_id,
               SUM(CASE WHEN event_type IN ('click', 'quick_add_click') THEN 1 ELSE 0 END) AS clicks,
               SUM(CASE WHEN event_type = 'added_to_cart' THEN 1 ELSE 0 END) AS cart_adds,
               SUM(CASE WHEN event_type = 'purchased' THEN 1 ELSE 0 END) AS purchases,
               COALESCE(SUM(CASE WHEN event_type = 'purchased' THEN revenue_amount ELSE 0 END), 0) AS revenue
        FROM recommendation_events
        WHERE product_id IS NOT NULL
        GROUP BY product_id
        LIMIT 25
      `,
      getPublishedProducts(250),
    ]);

    const titleById = new Map<string, string>();
    for (const p of allProds) {
      titleById.set(p.node.id, p.node.title);
    }

    topProducts = ((prodStats || []) as any[])
      .map((r) => ({
        productId: String(r.product_id),
        productTitle: titleById.get(String(r.product_id)) || String(r.product_id),
        clicks: Number(r.clicks || 0),
        cartAdditions: Number(r.cart_adds || 0),
        purchases: Number(r.purchases || 0),
        revenue: Number(r.revenue || 0),
      }))
      .sort(
        (a, b) => b.revenue - a.revenue || b.cartAdditions - a.cartAdditions || b.clicks - a.clicks,
      )
      .slice(0, 10);
  } catch {
    topProducts = [];
  }

  const totalInteractions = clicks + quickAddClicks;
  const clickThroughRate =
    impressions > 0 ? Number(((totalInteractions / impressions) * 100).toFixed(1)) : 0;
  const cartConversionRate =
    impressions > 0 ? Number(((cartAdditions / impressions) * 100).toFixed(1)) : 0;

  return {
    impressions,
    clicks,
    quickAddClicks,
    cartAdditions,
    ordersWithRecommendedProducts,
    revenueFromRecommendedProducts: Number(revenueFromRecommendedProducts.toFixed(2)),
    clickThroughRate,
    cartConversionRate,
    attributionMethod:
      "Direct line-item attribution: cart additions from Smart Bag Recommendations tag items with `rec_source`, persisted on `order_items.recommended_source` and summed across active non-deleted, non-cancelled orders.",
    topProducts,
  };
}

export const adminGetRecommendationAnalytics = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<RecommendationAnalyticsSummary> => {
    await assertAdmin(context as any, "marketing", "view");
    return adminGetRecommendationAnalyticsCore();
  });
