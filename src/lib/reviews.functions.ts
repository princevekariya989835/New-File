import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth-middleware";
import {
  summarize,
  type MyReview,
  type PublicReview,
  type ReviewSummary,
} from "@/lib/reviews-shared";
import { ensureDbSchema, getSql } from "@/lib/db";
import { sendAdminNewReviewNotification } from "@/lib/email";

function toIsoDate(val: any): string {
  if (!val) return new Date().toISOString();
  if (typeof val === "string") {
    const s = val.trim();
    if (s.includes(" ") && !s.includes("T")) {
      const parsed = new Date(s.replace(" ", "T") + "Z");
      if (!isNaN(parsed.getTime())) return parsed.toISOString();
    }
    const parsed = new Date(s);
    if (!isNaN(parsed.getTime())) return parsed.toISOString();
  }
  const parsed = new Date(val);
  return !isNaN(parsed.getTime()) ? parsed.toISOString() : new Date().toISOString();
}

export type ProductReviewsResult = {
  summary: ReviewSummary;
  reviews: PublicReview[];
};

export async function getProductReviewsDirect(productId: string): Promise<ProductReviewsResult> {
  try {
    const sql = getSql();
    const rawKey = String(productId || "").trim();
    if (!rawKey) {
      return { summary: summarize([]), reviews: [] };
    }

    // Fast primary lookup using composite index on (product_id, status, is_sample, created_at DESC)
    let resolvedProductId = rawKey;
    let rows = (await sql`
      SELECT r.id, r.product_id, r.user_id, r.author_name, r.rating, r.title, r.content as review,
        r.is_verified_buyer as verified_purchase, r.status, r.images, r.created_at, r.is_sample
      FROM reviews r
      WHERE r.product_id = ${resolvedProductId}
        AND (r.status = 'approved' OR r.status = 'Approved')
        AND (r.is_sample = 0 OR r.is_sample IS NULL OR r.is_sample = false)
      ORDER BY r.created_at DESC
    `) as any[];

    if ((!rows || rows.length === 0) && !rawKey.startsWith("prod_") && !rawKey.startsWith("prod-")) {
      const prodLookup = (await sql`
        SELECT id FROM products WHERE slug = ${rawKey} LIMIT 1
      `.catch(() => [])) as any[];
      if (prodLookup?.[0]?.id && String(prodLookup[0].id) !== rawKey) {
        resolvedProductId = String(prodLookup[0].id);
        rows = (await sql`
          SELECT r.id, r.product_id, r.user_id, r.author_name, r.rating, r.title, r.content as review,
            r.is_verified_buyer as verified_purchase, r.status, r.images, r.created_at, r.is_sample
          FROM reviews r
          WHERE r.product_id = ${resolvedProductId}
            AND (r.status = 'approved' OR r.status = 'Approved')
            AND (r.is_sample = 0 OR r.is_sample IS NULL OR r.is_sample = false)
          ORDER BY r.created_at DESC
        `) as any[];
      }
    }

    const reviews: PublicReview[] = (rows || []).map((r: any) => ({
      id: r.id,
      productId: r.product_id,
      author_name: r.author_name || "Customer",
      authorName: r.author_name || "Customer",
      rating: Number(r.rating || 5),
      title: r.title || null,
      review: r.review || "",
      verified_purchase: Boolean(r.verified_purchase),
      verifiedPurchase: Boolean(r.verified_purchase),
      is_sample: Boolean(r.is_sample),
      images: Array.isArray(r.images)
        ? r.images
        : typeof r.images === "string"
          ? JSON.parse(r.images)
          : [],
      created_at: toIsoDate(r.created_at),
      createdAt: toIsoDate(r.created_at),
    }));

    return { summary: summarize(reviews.map((r) => r.rating)), reviews };
  } catch {
    return { summary: summarize([]), reviews: [] };
  }
}

export const getProductReviews = createServerFn({ method: "POST" })
  .inputValidator((d: { productId: string }) => ({ productId: String(d.productId) }))
  .handler(async ({ data }): Promise<ProductReviewsResult> => {
    return getProductReviewsDirect(data.productId);
  });

export type ReviewEligibility = {
  canReview: boolean;
  willBeVerified: boolean;
  existing: MyReview | null;
};

export const getReviewEligibility = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { productId: string }) => ({ productId: String(d.productId) }))
  .handler(async ({ data, context }): Promise<ReviewEligibility> => {
    const sql = getSql();
    const authCtx = context as any;
    const mine = await sql`
      SELECT id, product_id, rating, title, content as review, images, is_verified_buyer as verified_purchase, status, created_at, updated_at, is_sample
      FROM reviews
      WHERE user_id = ${authCtx.userId}
        AND (product_id = ${data.productId} OR product_id IN (SELECT id FROM products WHERE slug = ${data.productId}))
      LIMIT 1
    `;

    const purchased = await sql`
      SELECT i.id
      FROM order_items i
      JOIN orders o ON i.order_id = o.id
      WHERE (i.product_id = ${data.productId} OR i.product_id IN (SELECT id FROM products WHERE slug = ${data.productId}))
        AND o.user_id = ${authCtx.userId}
        AND (o.status = 'Delivered' OR o.status = 'delivered')
      LIMIT 1
    `;

    const existingReview = mine[0]
      ? {
          id: mine[0].id,
          product_id: mine[0].product_id,
          rating: Number(mine[0].rating),
          title: mine[0].title || null,
          review: mine[0].review || null,
          images: Array.isArray(mine[0].images) ? mine[0].images : [],
          verified_purchase: Boolean(mine[0].verified_purchase),
          is_sample: Boolean(mine[0].is_sample),
          status: mine[0].status,
          created_at: new Date(mine[0].created_at).toISOString(),
          updated_at: new Date(mine[0].updated_at).toISOString(),
        }
      : null;

    return {
      canReview: true,
      willBeVerified: purchased.length > 0,
      existing: existingReview as unknown as MyReview,
    };
  });

export type ReviewInput = {
  productId: string;
  rating: number;
  title?: string | null;
  review?: string | null;
  images?: string[];
};

function normalize(d: ReviewInput) {
  const rating = Math.round(Number(d.rating));
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    throw new Error("Please choose a rating between 1 and 5 stars.");
  }
  const cleanStr = (val?: string | null, max = 2000) => {
    if (!val || typeof val !== "string") return null;
    const trimmed = val.trim().replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").slice(0, max);
    return trimmed.length > 0 ? trimmed : null;
  };
  const title = cleanStr(d.title, 100);
  const review = cleanStr(d.review, 2000);
  const images = Array.from(new Set((d.images ?? []).filter(Boolean)))
    .slice(0, 5)
    .filter((img): img is string => {
      if (typeof img !== "string") return false;
      const s = img.trim();
      return (
        (/^https?:\/\//i.test(s) && !s.includes("<") && !s.includes(">")) ||
        (s.startsWith("/") && !s.startsWith("//") && !s.includes("\\")) ||
        /^data:image\/(jpeg|jpg|png|webp|avif);base64,[A-Za-z0-9+/=]+$/i.test(s)
      );
    });
  return { rating, title, review, images };
}

export const submitReview = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: ReviewInput) => {
    if (!d?.productId || typeof d.productId !== "string") {
      throw new Error("Missing or invalid product ID.");
    }
    return {
      ...d,
      productId: String(d.productId).trim().slice(0, 100),
    };
  })
  .handler(async ({ data, context }): Promise<MyReview> => {
    const patch = normalize(data);
    const sql = getSql();
    const authCtx = context as any;

    const existing = await sql`
      SELECT id FROM reviews
      WHERE user_id = ${authCtx.userId}
        AND (product_id = ${data.productId} OR product_id IN (SELECT id FROM products WHERE slug = ${data.productId}))
      LIMIT 1
    `;

    // Only mark review as verified when confirmed by a delivered purchase in the system
    const purchased = await sql`
      SELECT i.id
      FROM order_items i
      JOIN orders o ON i.order_id = o.id
      WHERE (i.product_id = ${data.productId} OR i.product_id IN (SELECT id FROM products WHERE slug = ${data.productId}))
        AND o.user_id = ${authCtx.userId}
        AND (o.status = 'Delivered' OR o.status = 'delivered')
      LIMIT 1
    `;
    const isVerified = purchased.length > 0;
    const authorName = authCtx.user?.fullName || authCtx.user?.email || "Customer";

    if (existing.length > 0) {
      const reviewId = existing[0].id;
      await sql`
        UPDATE reviews SET
          rating = ${patch.rating},
          title = ${patch.title},
          content = ${patch.review || ""},
          images = ${JSON.stringify(patch.images)},
          is_verified_buyer = ${isVerified ? 1 : 0},
          is_sample = 0,
          updated_at = NOW()
        WHERE id = ${reviewId}
      `;
      return {
        id: reviewId,
        product_id: data.productId,
        rating: patch.rating,
        title: patch.title,
        review: patch.review,
        images: patch.images,
        verified_purchase: isVerified,
        is_sample: false,
        status: "approved",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      } as MyReview;
    }

    const reviewId = `rev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    await sql`
      INSERT INTO reviews (
        id, product_id, user_id, author_name, rating, title, content, is_verified_buyer, status, images, is_sample
      ) VALUES (
        ${reviewId}, ${data.productId}, ${authCtx.userId}, ${authorName}, ${patch.rating}, ${patch.title}, ${patch.review || ""},
        ${isVerified ? 1 : 0}, 'approved', ${JSON.stringify(patch.images)}, 0
      );
    `;

    // Notify store owner of new customer review (awaited)
    try {
      const prodRows = await sql`
        SELECT name FROM products WHERE id = ${data.productId} OR slug = ${data.productId} LIMIT 1
      `;
      const productName = prodRows[0]?.name || "Product";
      await sendAdminNewReviewNotification({
        reviewId,
        productName,
        productId: data.productId,
        authorName,
        customerEmail: authCtx.user?.email || null,
        rating: patch.rating,
        title: patch.title,
        reviewText: patch.review || "",
        isVerifiedPurchase: isVerified,
      });
    } catch (reviewEmailErr) {
      console.warn("[Reviews] Admin review notification notice:", reviewEmailErr);
    }

    return {
      id: reviewId,
      product_id: data.productId,
      rating: patch.rating,
      title: patch.title,
      review: patch.review,
      images: patch.images,
      verified_purchase: isVerified,
      is_sample: false,
      status: "approved",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as MyReview;
  });

export const getMyReviews = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<MyReview[]> => {
    const sql = getSql();
    const authCtx = context as any;
    const rows = await sql`
      SELECT r.id, r.product_id, r.rating, r.title, r.content as review, r.images, r.is_verified_buyer as verified_purchase,
        r.status, r.created_at, r.updated_at, p.name as product_name, p.slug as product_slug, p.images as product_images
      FROM reviews r
      LEFT JOIN products p ON r.product_id = p.id
      WHERE r.user_id = ${authCtx.userId}
      ORDER BY r.created_at DESC
    `;

    return rows.map((r: any) => {
      const pImages = Array.isArray(r.product_images)
        ? r.product_images
        : typeof r.product_images === "string"
          ? JSON.parse(r.product_images)
          : [];
      return {
        id: r.id,
        product_id: r.product_id,
        rating: Number(r.rating || 5),
        title: r.title || null,
        review: r.review || null,
        images: Array.isArray(r.images)
          ? r.images
          : typeof r.images === "string"
            ? JSON.parse(r.images)
            : [],
        verified_purchase: Boolean(r.verified_purchase),
        status: r.status,
        created_at: new Date(r.created_at).toISOString(),
        updated_at: new Date(r.updated_at).toISOString(),
        product: r.product_name
          ? {
              name: r.product_name,
              slug: r.product_slug,
              image: pImages[0] ?? null,
            }
          : null,
      } as MyReview;
    });
  });
