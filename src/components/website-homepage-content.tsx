import { useMemo, useState, useRef, useEffect, useCallback } from "react";
import { Link } from "@tanstack/react-router";
import { DenimDropSection, PairAndSaveSection } from "@/components/home/denim-pair-sections";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Truck,
  RotateCcw,
  MapPin,
  Package,
  ShieldCheck,
  Star,
  Heart,
  CheckCircle2,
  Zap,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Flame,
  Layers,
  Eye,
  RefreshCw,
  ShoppingBag,
} from "lucide-react";
import { BrandName } from "@/components/brand-name";
import { ProductCard } from "@/components/product-card";
import { EmptyProducts } from "@/components/empty-products";
import { ShopSkeleton } from "@/components/shop/shop-skeleton";
import type { CatalogProduct } from "@/lib/catalog";
import type { WebsiteConfig, WebsiteSectionType } from "@/lib/website-config.types";
import { StreetwearHero } from "@/components/ui/streetwear-hero";
import { ImageStreamHero, type StreamImage } from "@/components/ui/image-stream-hero";
import { MobileCategoryNavigation } from "@/components/home/mobile-category-navigation";

interface WebsiteHomepageContentProps {
  config: WebsiteConfig;
  products: CatalogProduct[];
  isLoadingProducts?: boolean;
  isPreview?: boolean;
}

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Sparkles,
  Truck,
  RotateCcw,
  MapPin,
  Package,
  ShieldCheck,
  Star,
  Heart,
  CheckCircle2,
  Zap,
};

function FeaturedProductsSection({
  featuredProducts,
  displayedProducts,
  isLoadingProducts,
}: {
  featuredProducts: WebsiteConfig["featuredProducts"];
  displayedProducts: CatalogProduct[];
  isLoadingProducts: boolean;
}) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 6);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 6);
  }, []);

  useEffect(() => {
    checkScroll();
    const handleResize = () => checkScroll();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [checkScroll, displayedProducts]);

  const scroll = (direction: "left" | "right") => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const step = el.clientWidth * 0.75;
    el.scrollBy({
      left: direction === "left" ? -step : step,
      behavior: "smooth",
    });
  };

  const count = displayedProducts.length;

  return (
    <section
      key="sec-featured"
      className="mx-auto w-full max-w-[1400px] px-6 py-16 md:px-10 md:py-24"
    >
      {/* Standardized 3-tier section header: label, heading + controls, description (Issue 3, 5) */}
      <div className="mb-8 md:mb-10">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em] text-muted-foreground">
          Curated Drops
        </p>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-3xl font-bold tracking-tight md:text-5xl leading-none">
            {featuredProducts.title || "Featured."}
          </h2>
          <div className="flex items-center gap-3 sm:gap-4">
            <a
              href="/shop"
              className="group inline-flex h-9 min-h-[36px] items-center gap-1.5 rounded-full border border-border bg-background px-4 text-xs sm:text-sm font-semibold text-foreground transition-all hover:bg-secondary hover:border-foreground/30 active:scale-98"
            >
              <span>View All</span>
              <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </a>
            {count > 4 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => scroll("left")}
                  disabled={!canScrollLeft}
                  aria-label="Previous products"
                  className="flex h-9 w-9 min-h-[36px] min-w-[36px] items-center justify-center rounded-full border border-border bg-background transition-colors hover:bg-secondary disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scroll("right")}
                  disabled={!canScrollRight}
                  aria-label="Next products"
                  className="flex h-9 w-9 min-h-[36px] min-w-[36px] items-center justify-center rounded-full border border-border bg-background transition-colors hover:bg-secondary disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>
        {featuredProducts.subtitle && (
          <p className="mt-2 text-sm text-muted-foreground">
            {featuredProducts.subtitle}
          </p>
        )}
      </div>

      {isLoadingProducts ? (
        <ShopSkeleton count={featuredProducts.limit || 8} />
      ) : count === 0 ? (
        <EmptyProducts />
      ) : count <= 4 ? (
        <div
          className={`grid gap-x-4 gap-y-10 md:gap-x-6 ${
            count === 1
              ? "grid-cols-1 max-w-sm"
              : count === 2
                ? "grid-cols-2 max-w-2xl"
                : count === 3
                  ? "grid-cols-2 md:grid-cols-3"
                  : "grid-cols-2 md:grid-cols-4"
          }`}
        >
          {displayedProducts.map((p) => (
            <ProductCard key={p.node.id} product={p} priority={false} />
          ))}
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          onScroll={checkScroll}
          className="flex gap-4 md:gap-6 overflow-x-auto snap-x snap-mandatory scrollbar-none pb-4"
          style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
        >
          {displayedProducts.map((p) => (
            <div
              key={p.node.id}
              className="w-[calc(50%-0.5rem)] sm:w-[calc(33.333%-1rem)] lg:w-[calc(25%-1.125rem)] shrink-0 snap-start"
            >
              <ProductCard product={p} priority={false} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const COLLECTION_CARD_PRESETS = [
  {
    key: "printed",
    eyebrow: "SIGNATURE",
    title: "Printed Tees",
    description: "Statement prints. Limited runs.",
    fallbackImg: "/assets/collections/collection-printed-tees.jpg",
    objectPosition: "object-top",
  },
  {
    key: "custom",
    eyebrow: "DESIGN YOUR OWN",
    title: "Custom Printing",
    description: "Your design. Our canvas.",
    fallbackImg: "/assets/collections/collection-custom-printing.jpg",
    objectPosition: "object-top",
  },
  {
    key: "pairs",
    eyebrow: "OUTFIT BUNDLES",
    title: "Pairs",
    description: "Curated Tee + Denim fits. Save more.",
    fallbackImg: "/assets/collections/collection-pairs.jpg",
    objectPosition: "object-top",
  },
  {
    key: "limited-edition",
    eyebrow: "ARCHIVE DROPS",
    title: "Limited Edition",
    description: "Small-batch drops. Once gone, gone.",
    fallbackImg: "/assets/collections/collection-best-sellers.jpg",
    objectPosition: "object-top",
  },
];

export function WebsiteHomepageContent({
  config,
  products,
  isLoadingProducts = false,
  isPreview = false,
}: WebsiteHomepageContentProps) {
  const {
    hero,
    collections,
    featuredProducts,
    whyUs,
    promoBanner,
    reviewsSection,
    sectionOrder,
    announcement,
  } = config;

  // Filter products if custom featured list is provided
  const displayedProducts = useMemo(() => {
    if (!products || !Array.isArray(products)) return [];
    if (featuredProducts.productIds && featuredProducts.productIds.length > 0) {
      const selected = products.filter(
        (p) =>
          featuredProducts.productIds.includes(p.node.id) ||
          featuredProducts.productIds.includes(p.node.productId) ||
          featuredProducts.productIds.includes(p.node.handle),
      );
      if (selected.length > 0) return selected.slice(0, featuredProducts.limit || 8);
    }
    return products.slice(0, featuredProducts.limit || 8);
  }, [products, featuredProducts]);

  // Section order
  const activeSections = useMemo(() => {
    if (!sectionOrder?.sections || sectionOrder.sections.length === 0) {
      return [
        { id: "announcement" as WebsiteSectionType, enabled: true },
        { id: "hero" as WebsiteSectionType, enabled: true },
        { id: "collections" as WebsiteSectionType, enabled: true },
        { id: "featuredProducts" as WebsiteSectionType, enabled: true },
        { id: "denimDrop" as WebsiteSectionType, enabled: true },
        { id: "pairAndSave" as WebsiteSectionType, enabled: true },
        { id: "promoBanner" as WebsiteSectionType, enabled: true },
        { id: "whyUs" as WebsiteSectionType, enabled: true },
        { id: "reviews" as WebsiteSectionType, enabled: true },
      ];
    }
    return sectionOrder.sections.filter((s) => s.enabled);
  }, [sectionOrder]);

  return (
    <div className="flex flex-col w-full">
      {activeSections.map((sec) => {
        switch (sec.id) {
          case "announcement": {
            return null;
          }

          case "hero": {
            return <StreetwearHero key="sec-hero" hero={hero} isPreview={isPreview} />;
          }

          case "collections": {
            const enabledCollections = (collections || []).filter((c) => c.enabled !== false);
            if (enabledCollections.length === 0) return null;

            return (
              <section
                key="sec-collections"
                className="mx-auto w-full max-w-[1400px] overflow-x-clip px-6 py-12 sm:py-16 md:px-10 md:py-24"
              >
                {/* Section Header matching reference */}
                <div className="mb-8 md:mb-12">
                  <div className="flex items-center gap-2.5 mb-2.5 sm:mb-3">
                    <span className="text-xs sm:text-sm font-bold uppercase tracking-[0.25em] text-brand-red">
                      COLLECTIONS
                    </span>
                    <div className="h-px w-10 sm:w-14 bg-border/80" />
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div>
                      <h2 className="text-3xl font-black tracking-tight text-foreground sm:text-4xl md:text-5xl lg:text-[3.25rem] leading-[1.08]">
                        More than just <span className="text-brand-red">Tees.</span>
                      </h2>
                      <p className="mt-2 sm:mt-2.5 text-sm sm:text-base text-muted-foreground font-normal">
                        Iconic designs, everyday fits, made for your story.
                      </p>
                    </div>

                    <a
                      href="/shop"
                      className="group inline-flex h-9 sm:h-10 shrink-0 items-center gap-2 rounded-full border border-border bg-background px-4 sm:px-5 text-xs sm:text-sm font-semibold text-foreground transition-all duration-200 hover:bg-secondary hover:border-foreground/30 active:scale-95 shadow-2xs self-start sm:self-center"
                    >
                      <span>View All</span>
                      <ArrowUpRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </a>
                  </div>
                </div>

                {/* Mobile View (< md): Compact Horizontal Category Selector matching reference */}
                <div className="block md:hidden">
                  <MobileCategoryNavigation collections={enabledCollections} />
                </div>

                {/* Desktop View (>= md): Clean 4-Column Grid with zero clipping or overflow */}
                <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-4 gap-5 xl:gap-6">
                  {enabledCollections.map((c, idx) => {
                    const preset = COLLECTION_CARD_PRESETS[idx % COLLECTION_CARD_PRESETS.length];
                    const imgUrl = c.imageUrl || preset.fallbackImg;
                    const rawTitle = c.title || preset.title;
                    const displayTitle = rawTitle.replace(/\bDTF\s*/i, "").trim() || preset.title;
                    const eyebrow = preset.eyebrow;
                    const description = (c as any).description || preset.description;
                    const link =
                      c.link && c.link !== "/shop"
                        ? c.link
                        : idx === 1
                          ? "/design"
                          : idx === 2
                            ? "/collections/pairs"
                            : idx === 3
                              ? "/collections/limited-edition"
                              : "/shop";

                    return (
                      <div
                        key={c.id || idx}
                        className="w-full min-w-0"
                      >
                        <a
                          href={link}
                          className="group relative flex aspect-[3/4] w-full flex-col justify-end overflow-hidden rounded-2xl md:rounded-3xl bg-neutral-900 p-4 lg:p-5 text-white border border-border/40 shadow-xs transition-transform duration-300 hover:scale-[1.01]"
                        >
                          {imgUrl && (
                            <img
                              src={imgUrl}
                              alt={displayTitle}
                              width={400}
                              height={533}
                              loading="lazy"
                              decoding="async"
                              className={`absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105 ${preset.objectPosition}`}
                            />
                          )}

                          {/* Dark gradient overlay making bottom text readable without dimming entire image */}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none" />

                          {/* Content at bottom: Labels on left, circular arrow button on right */}
                          <div className="relative z-10 flex w-full items-end justify-between gap-2.5">
                            <div className="flex flex-col min-w-0 flex-1">
                              <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/75 mb-1 leading-tight">
                                {eyebrow}
                              </span>
                              <h3 className="text-lg lg:text-[19px] xl:text-[22px] font-bold tracking-tight text-white leading-[1.15]">
                                {displayTitle}
                              </h3>
                              <p className="mt-1 text-xs sm:text-[13px] text-white/80 font-normal leading-snug line-clamp-2">
                                {description}
                              </p>
                            </div>

                            <div className="shrink-0 mb-0.5">
                              <div className="flex h-9 w-9 xl:h-10 xl:w-10 items-center justify-center rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-white transition-all duration-300 group-hover:bg-white group-hover:text-black group-hover:scale-110 shadow-sm">
                                <ArrowUpRight className="h-4 w-4 xl:h-5 xl:w-5 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                              </div>
                            </div>
                          </div>
                        </a>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          }

          case "featuredProducts": {
            if (!featuredProducts?.enabled) return null;

            return (
              <FeaturedProductsSection
                key="sec-featured"
                featuredProducts={featuredProducts}
                displayedProducts={displayedProducts}
                isLoadingProducts={isLoadingProducts}
              />
            );
          }

          case "denimDrop": {
            return <DenimDropSection key="sec-denim-drop" />;
          }

          case "pairAndSave": {
            return <PairAndSaveSection key="sec-pair-save" />;
          }

          case "whyUs": {
            if (!whyUs?.items || whyUs.items.length === 0) return null;

            return (
              <section key="sec-whyus" className="bg-secondary py-16 md:py-20">
                <div className="mx-auto max-w-[1400px] px-6 md:px-10">
                  {/* Standardized 3-tier section header: label, heading, description (Issue 3) */}
                  <div className="mb-8 sm:mb-10 max-w-3xl">
                    <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em] text-muted-foreground">
                      {whyUs.badge || "Why RIOTOUS"}
                    </p>
                    <h2 className="text-3xl font-bold tracking-tight md:text-5xl leading-none">
                      {whyUs.title || "Built for the ones who create."}
                    </h2>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Heavyweight cotton and high-density DTF prints engineered for creators.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-y-10 gap-x-8 md:grid-cols-3">
                    {whyUs.items.map((f) => {
                      const IconComp = ICON_MAP[f.iconName] || Sparkles;
                      return (
                        <div key={f.id} className="group">
                          {/* Tight icon-to-heading gap (Issue 6) */}
                          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-background transition-colors group-hover:bg-brand-red group-hover:text-white">
                            <IconComp className="h-5 w-5" />
                          </div>
                          <h3 className="text-base font-semibold tracking-tight leading-snug">{f.title}</h3>
                          <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed">
                            {f.description}
                            {f.title.toLowerCase().includes("return") && (
                              <Link
                                to="/refund-policy"
                                className="ml-1.5 inline-flex items-center text-xs font-semibold text-foreground underline hover:text-brand-red transition-colors"
                              >
                                Read policy
                              </Link>
                            )}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          }

          case "promoBanner": {
            if (!promoBanner?.enabled || promoBanner.status === "disabled") return null;

            return (
              <section
                key="sec-promo"
                className="mx-auto max-w-[1400px] px-6 py-20 md:px-10 md:py-24"
              >
                <div className="relative overflow-hidden rounded-3xl bg-brand-red p-10 text-background md:p-20">
                  <div className="metallic-shine absolute inset-0 opacity-30" />
                  <div className="relative mx-auto flex flex-col items-center text-center max-w-2xl text-white">
                    {promoBanner.badge && (
                      <p className="mb-4 text-xs font-semibold uppercase tracking-[0.25em] opacity-80">
                        {promoBanner.badge}
                      </p>
                    )}
                    <h2 className="text-4xl font-bold tracking-tight md:text-5xl whitespace-pre-line">
                      {promoBanner.title}
                    </h2>
                    {promoBanner.description && (
                      <p className="mt-5 max-w-lg mx-auto text-sm sm:text-base opacity-90 leading-relaxed">{promoBanner.description}</p>
                    )}
                    {promoBanner.buttonText && (
                      <a
                        href={promoBanner.buttonLink || "/design"}
                        className="group mt-8 inline-flex h-12 min-h-[48px] items-center justify-center gap-2.5 rounded-full bg-background px-8 text-xs sm:text-sm font-bold uppercase tracking-wider text-foreground shadow-lg transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0"
                      >
                        <span>{promoBanner.buttonText}</span>
                        <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </a>
                    )}
                  </div>
                </div>
              </section>
            );
          }

          case "reviews": {
            if (!reviewsSection?.enabled) return null;

            return (
              <section
                key="sec-reviews"
                className="mx-auto max-w-[1400px] px-6 pb-20 md:px-10 md:pb-24"
              >
                {/* Standardized 3-tier section header: label, heading, description (Issue 3) */}
                <div className="mb-8 md:mb-10 max-w-2xl">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em] text-muted-foreground">
                    {reviewsSection.badge || "Reviews"}
                  </p>
                  <h2 className="text-3xl font-bold tracking-tight md:text-4xl leading-none">
                    {reviewsSection.title || "Straight from the community."}
                  </h2>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Unfiltered reviews from verified creators wearing RIOTOUS across India.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="rounded-2xl border border-border bg-background p-8">
                      <div className="flex gap-1 text-amber-500">
                        {Array.from({ length: 5 }).map((_, s) => (
                          <span key={s} className="text-base">
                            ★
                          </span>
                        ))}
                      </div>
                      <p className="mt-4 text-sm text-foreground font-medium">
                        {i === 0
                          ? "“The quality of the DTF print on the oversized tee exceeded my expectations. Vibrant and doesn't crack!”"
                          : i === 1
                            ? "“Best custom apparel studio in India. The design canvas makes ordering effortless.”"
                            : "“Heavyweight fabric, fast dispatch, and signature box packaging. Will order again.”"}
                      </p>
                      <p className="mt-4 text-xs font-medium text-muted-foreground">
                        {i === 0
                          ? "Aryan S. · Verified Buyer"
                          : i === 1
                            ? "Sneha P. · Streetwear Creator"
                            : "Dev K. · Verified Buyer"}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            );
          }

          default:
            return null;
        }
      })}
    </div>
  );
}

export const TEE_STREAM_IMAGES: StreamImage[] = [
  {
    src: "/products/zoro-black-1.jpg",
    alt: "RIOTOUS Oni Zoro Archive Oversized T-Shirt - Front Chest",
    title: "Oni Zoro Black",
  },
  {
    src: "/products/zoro-black-2.jpg",
    alt: "RIOTOUS Oni Zoro Archive Oversized T-Shirt - Back Graphic",
    title: "Oni Zoro Back Graphic",
  },
  {
    src: "/products/zenitsu-maroon-1.jpg",
    alt: "RIOTOUS Thunder Breath Maroon Oversized T-Shirt - Front",
    title: "Thunder Breath Maroon",
  },
  {
    src: "/products/zenitsu-maroon-2.jpg",
    alt: "RIOTOUS Thunder Breath Maroon Oversized T-Shirt - Back Graphic",
    title: "Thunder Breath Graphic",
  },
  {
    src: "/products/zoro-olive-1.jpg",
    alt: "RIOTOUS Katana Ronin Olive Oversized T-Shirt - Front",
    title: "Katana Ronin Olive",
  },
  {
    src: "/products/zoro-olive-2.jpg",
    alt: "RIOTOUS Katana Ronin Olive Oversized T-Shirt - Back Graphic",
    title: "Katana Ronin Graphic",
  },
  {
    src: "/assets/tee-black-front.webp",
    alt: "RIOTOUS Heavyweight 240 GSM Combed Cotton Black Tee - Front",
    title: "240 GSM Heavyweight Black",
  },
  {
    src: "/assets/tee-black-back.webp",
    alt: "RIOTOUS Heavyweight 240 GSM DTF Print Black Tee - Back",
    title: "HD DTF 12-Pass Print",
  },
  {
    src: "/assets/tee-maroon-front.webp",
    alt: "RIOTOUS Boxy Fit Drop Shoulder Maroon Tee - Front",
    title: "Boxy Drop Shoulder",
  },
  {
    src: "/assets/tee-maroon-back.webp",
    alt: "RIOTOUS Boxy Fit Drop Shoulder Maroon Tee - Back",
    title: "Archival DTF Back Canvas",
  },
  {
    src: "/assets/tee-olive-front.webp",
    alt: "RIOTOUS Streetwear Olive Green Tee - Front",
    title: "Tactical Ronin Green",
  },
  {
    src: "/assets/tee-olive-back.webp",
    alt: "RIOTOUS Streetwear Olive Green Tee - Back",
    title: "Pocket Katana Print",
  },
];

function WebsiteHero({ hero, isPreview }: { hero: WebsiteConfig["hero"]; isPreview: boolean }) {
  return <StreetwearHero hero={hero} isPreview={isPreview} />;
}

