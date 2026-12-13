import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Edit2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import {
  adminGetTierCampaign,
  adminSaveTierCampaign,
  type CouponRecord,
  type SaveTierCampaignInput,
} from "@/lib/coupons.functions";
import {
  DEFAULT_COUPON_UI,
  SUGGESTED_TIER_CAMPAIGN_TIERS,
  computeProjectedPriceForOffer,
  evaluateTierCampaignProgress,
  formatInrAmount,
  normalizeCouponCode,
  validateTierCampaignInput,
  type TierRuleConfig,
} from "@/lib/coupon-engine";
import { CouponTicketCard } from "@/components/coupons/coupon-ticket-card";
import { TierProgressBar } from "@/components/coupons/tier-progress-bar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";

interface CouponTierCampaignPanelProps {
  coupons: CouponRecord[];
  availableCategories: string[];
  products: Array<{ id: string; name: string; category?: string | null; price?: number }>;
  onEditExistingCoupon: (coupon: CouponRecord) => void;
  onCreateSuggestedCoupon: (preset: {
    code: string;
    name: string;
    discountPercentage: number;
    minimumOrderValue: number;
    maximumDiscount: number | null;
  }) => void;
}

export function CouponTierCampaignPanel({
  coupons,
  availableCategories,
  products,
  onEditExistingCoupon,
  onCreateSuggestedCoupon,
}: CouponTierCampaignPanelProps) {
  const qc = useQueryClient();
  const getTierCampaignFn = useServerFn(adminGetTierCampaign);
  const saveTierCampaignFn = useServerFn(adminSaveTierCampaign);

  const { data: savedCampaign, isLoading } = useQuery({
    queryKey: ["admin", "tier-campaign"],
    queryFn: () => getTierCampaignFn(),
  });

  const [isEnabled, setIsEnabled] = useState(false);
  const [heading, setHeading] = useState("UNLOCK UP TO 20% OFF");
  const [autoApply, setAutoApply] = useState(true);
  const [showProgressBar, setShowProgressBar] = useState(true);
  const [allowStacking, setAllowStacking] = useState(false);
  const [eligibleCategories, setEligibleCategories] = useState<string[]>([]);
  const [excludedProductIds, setExcludedProductIds] = useState<string[]>([]);
  const [excludedSearch, setExcludedSearch] = useState("");
  const [tiers, setTiers] = useState<TierRuleConfig[]>([]);
  const [previewBagSubtotal, setPreviewBagSubtotal] = useState<number>(699);

  useEffect(() => {
    if (!savedCampaign) return;
    setIsEnabled(Boolean(savedCampaign.isEnabled));
    setHeading(savedCampaign.heading || "UNLOCK UP TO 20% OFF");
    setAutoApply(savedCampaign.autoApply !== false);
    setShowProgressBar(savedCampaign.showProgressBar !== false);
    setAllowStacking(Boolean(savedCampaign.allowStacking));
    setEligibleCategories(savedCampaign.eligibleCategories || []);
    setExcludedProductIds(savedCampaign.excludedProductIds || []);
    setTiers(savedCampaign.tiers || []);
  }, [savedCampaign]);

  const couponByCodeMap = useMemo(() => {
    const map = new Map<string, CouponRecord>();
    for (const c of coupons) {
      map.set(normalizeCouponCode(c.code), c);
    }
    return map;
  }, [coupons]);

  const activeNonArchivedCoupons = useMemo(
    () => coupons.filter((c) => !c.deletedAt),
    [coupons],
  );

  const validation = useMemo(
    () => validateTierCampaignInput({ isEnabled, tiers }),
    [isEnabled, tiers],
  );

  // Inspect whether any tier links to an existing coupon whose DB rule differs (e.g. RIO20 at 10% OFF).
  const ruleMismatches = useMemo(() => {
    const warnings: Array<{
      tierIndex: number;
      code: string;
      coupon: CouponRecord | null;
      reason: string;
    }> = [];

    tiers.forEach((tier, idx) => {
      const normalized = normalizeCouponCode(tier.couponCode);
      if (!normalized) return;
      const existing = couponByCodeMap.get(normalized) ?? null;

      if (!existing) {
        warnings.push({
          tierIndex: idx,
          code: normalized,
          coupon: null,
          reason: `No coupon named "${normalized}" exists in the database yet. Create or select an existing coupon before enabling.`,
        });
        return;
      }

      if (existing.deletedAt) {
        warnings.push({
          tierIndex: idx,
          code: normalized,
          coupon: existing,
          reason: `"${normalized}" is currently archived. Restore or edit it before linking it to a live tier.`,
        });
        return;
      }

      if (
        existing.discountType !== "percentage" ||
        Math.abs(existing.discountValue - tier.discountPercentage) > 0.01
      ) {
        warnings.push({
          tierIndex: idx,
          code: normalized,
          coupon: existing,
          reason: `Existing coupon "${normalized}" currently gives ${
            existing.discountType === "percentage"
              ? `${existing.discountValue}% OFF`
              : `${formatInrAmount(existing.discountValue)} OFF`
          } (Min ${formatInrAmount(existing.minimumOrderValue)}), while Tier ${idx + 1} configures ${
            tier.discountPercentage
          }% OFF. Review "${normalized}" intentionally—this panel will never overwrite it silently.`,
        });
      } else if (!existing.isActive) {
        warnings.push({
          tierIndex: idx,
          code: normalized,
          coupon: existing,
          reason: `Coupon "${normalized}" is currently Disabled in your Coupons list.`,
        });
      }
    });

    return warnings;
  }, [tiers, couponByCodeMap]);

  const saveMut = useMutation({
    mutationFn: (payload: SaveTierCampaignInput) => saveTierCampaignFn({ data: payload }),
    onSuccess: (res) => {
      toast.success(
        res.isEnabled
          ? "Tier discount campaign saved and live on storefront"
          : "Tier campaign draft saved (currently disabled)",
      );
      qc.invalidateQueries({ queryKey: ["admin", "tier-campaign"] });
      qc.invalidateQueries({ queryKey: ["public", "product-coupons"] });
      qc.invalidateQueries({ queryKey: ["public", "checkout-coupons"] });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Unable to save tier campaign settings");
    },
  });

  const handleLoadSuggestedPreset = () => {
    setHeading("UNLOCK UP TO 20% OFF");
    setTiers(SUGGESTED_TIER_CAMPAIGN_TIERS.map((t) => ({ ...t })));
    toast.info(
      "Loaded draft preset (₹699 / ₹1,398 / ₹2,097). Review coupon mappings (including RIO20) before saving or enabling.",
    );
  };

  const handleAddTier = () => {
    const sorted = [...tiers].sort((a, b) => a.minSubtotal - b.minSubtotal);
    const last = sorted[sorted.length - 1];
    const nextMin = last ? last.minSubtotal + 699 : 699;
    const nextPct = last ? Math.min(90, last.discountPercentage + 5) : 10;
    const fallbackCode = activeNonArchivedCoupons[0]?.code || `RIO${Math.round(nextPct)}`;
    setTiers([
      ...tiers,
      {
        id: `tier_${Date.now()}`,
        minSubtotal: nextMin,
        discountPercentage: nextPct,
        maximumDiscount: null,
        couponId: activeNonArchivedCoupons[0]?.id ?? null,
        couponCode: fallbackCode,
        label: `${nextPct}% OFF`,
      },
    ]);
  };

  const updateTierRow = (index: number, patch: Partial<TierRuleConfig>) => {
    setTiers((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const next = { ...row, ...patch };
        if (patch.discountPercentage !== undefined) {
          next.label = `${patch.discountPercentage}% OFF`;
        }
        return next;
      }),
    );
  };

  const removeTierRow = (index: number) => {
    setTiers((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (saveMut.isPending) return;
    if (!validation.valid) {
      toast.error(validation.error);
      return;
    }

    const enrichedTiers: TierRuleConfig[] = [...tiers]
      .sort((a, b) => a.minSubtotal - b.minSubtotal)
      .map((t, idx) => {
        const normalized = normalizeCouponCode(t.couponCode);
        const match = couponByCodeMap.get(normalized);
        return {
          ...t,
          id: t.id || `tier_${idx + 1}`,
          minSubtotal: Number(t.minSubtotal),
          discountPercentage: Number(t.discountPercentage),
          maximumDiscount:
            t.maximumDiscount !== null && t.maximumDiscount !== undefined && Number(t.maximumDiscount) > 0
              ? Number(t.maximumDiscount)
              : null,
          couponCode: normalized,
          couponId: match?.id ?? t.couponId ?? null,
          label: `${Number(t.discountPercentage)}% OFF`,
        };
      });

    saveMut.mutate({
      isEnabled,
      heading: heading.trim() || "UNLOCK UP TO 20% OFF",
      autoApply,
      showProgressBar,
      allowStacking,
      eligibleCategories,
      excludedProductIds,
      tiers: enrichedTiers,
    });
  };

  const filteredProducts = useMemo(() => {
    if (!excludedSearch.trim()) return products.slice(0, 40);
    const q = excludedSearch.trim().toLowerCase();
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.category || "").toLowerCase().includes(q),
      )
      .slice(0, 40);
  }, [products, excludedSearch]);

  // Live preview evaluation against the simulated cart subtotal
  const previewEvaluation = useMemo(() => {
    const draftCampaign = {
      id: "preview",
      isEnabled: tiers.length > 0,
      heading: heading.trim() || "UNLOCK UP TO 20% OFF",
      autoApply,
      showProgressBar: true,
      allowStacking,
      eligibleCategories,
      excludedProductIds,
      tiers,
      updatedAt: null,
      updatedBy: null,
    };

    const simulatedItems =
      previewBagSubtotal > 0
        ? [
            {
              productId: "preview_item",
              category: eligibleCategories[0] || "Essential Tees",
              department: "men",
              price: previewBagSubtotal,
              quantity: 1,
            },
          ]
        : [];

    return evaluateTierCampaignProgress({
      campaign: draftCampaign,
      items: simulatedItems,
    });
  }, [tiers, heading, autoApply, allowStacking, eligibleCategories, excludedProductIds, previewBagSubtotal]);

  const previewTicketOffer = useMemo(() => {
    const targetTier = previewEvaluation.activeTier || previewEvaluation.tiers[0] || null;
    if (!targetTier) return null;

    const sampleItemPrice = 699;
    const projection = computeProjectedPriceForOffer({
      unitPriceRupees: sampleItemPrice,
      discountType: "percentage",
      discountValue: targetTier.discountPercentage,
      maximumDiscount: targetTier.maximumDiscount,
    });

    const isUnlocked = Boolean(previewEvaluation.activeTier);
    const code = normalizeCouponCode(targetTier.couponCode) || "RIO10";

    return {
      code,
      discountLabel: `${targetTier.discountPercentage}% OFF`,
      title: `Tier Discount (${formatInrAmount(targetTier.minSubtotal)}+)`,
      projectedPrice: projection.finalPrice,
      projectedSavings: projection.savings,
      minimumOrderValue: targetTier.minSubtotal,
      minimumQuantity: 1,
      firstOrderOnly: false,
      requiresCondition: !isUnlocked,
      isCurrentlySatisfied: isUnlocked,
      conditionSummary: isUnlocked
        ? `Unlocked at bag subtotal ${formatInrAmount(previewBagSubtotal)}`
        : `Add ${formatInrAmount(targetTier.minSubtotal - previewBagSubtotal)} more to unlock ${targetTier.discountPercentage}% OFF`,
      ui: DEFAULT_COUPON_UI,
    };
  }, [previewEvaluation, previewBagSubtotal]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 w-full rounded-2xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="grid gap-6 xl:grid-cols-[1fr_420px] items-start">
      {/* LEFT: Campaign Configuration */}
      <div className="space-y-6">
        <div className="rounded-2xl border border-border bg-card p-5 space-y-5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-brand-red" />
                <h2 className="text-lg font-bold">Tier-Based Discount Campaign</h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                    isEnabled
                      ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                      : "bg-secondary text-muted-foreground border-border"
                  }`}
                >
                  {isEnabled ? "Live on Storefront" : "Disabled (Draft)"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Reward bigger carts with stepped percentage savings, a live progress bar on PDP &amp; checkout, and paise-exact discount allocation.
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <Label htmlFor="tier-campaign-enable" className="text-xs font-semibold cursor-pointer">
                Enable Campaign
              </Label>
              <Switch
                id="tier-campaign-enable"
                checked={isEnabled}
                onCheckedChange={setIsEnabled}
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="tier-heading">Progress Bar Heading</Label>
              <Input
                id="tier-heading"
                value={heading}
                onChange={(e) => setHeading(e.target.value)}
                placeholder="UNLOCK UP TO 20% OFF"
                maxLength={80}
              />
            </div>

            <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/20 p-3.5 cursor-pointer">
              <div>
                <p className="text-sm font-semibold">Auto-Apply Best Eligible Tier</p>
                <p className="text-xs text-muted-foreground">
                  Automatically selects highest unlocked tier in checkout unless user applies a better permitted code.
                </p>
              </div>
              <Switch checked={autoApply} onCheckedChange={setAutoApply} />
            </label>

            <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/20 p-3.5 cursor-pointer">
              <div>
                <p className="text-sm font-semibold">Show Progress Bar</p>
                <p className="text-xs text-muted-foreground">
                  Displays tier milestone tracker inside PDP ticket cards, cart drawer, and checkout.
                </p>
              </div>
              <Switch checked={showProgressBar} onCheckedChange={setShowProgressBar} />
            </label>

            <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/20 p-3.5 cursor-pointer sm:col-span-2">
              <div>
                <p className="text-sm font-semibold">Allow Stacking with Other Promo / Bundle Discounts</p>
                <p className="text-xs text-muted-foreground">
                  Keep OFF to prevent combining tier discounts with Pair &amp; Save bundles or non-stackable coupons.
                </p>
              </div>
              <Switch checked={allowStacking} onCheckedChange={setAllowStacking} />
            </label>
          </div>
        </div>

        {/* TIER RULES BUILDER */}
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                Tier Milestones ({tiers.length})
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Each tier maps a minimum eligible subtotal to a percentage discount and existing coupon code.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleLoadSuggestedPreset}
                className="rounded-xl text-xs gap-1.5"
              >
                <Wand2 className="h-3.5 w-3.5" />
                Load Draft Preset (₹699 / ₹1,398 / ₹2,097)
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleAddTier}
                className="rounded-xl text-xs gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Tier
              </Button>
            </div>
          </div>

          {!validation.valid && (
            <div className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{validation.error}</span>
            </div>
          )}

          {ruleMismatches.length > 0 && (
            <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
              <div className="flex items-center gap-2 font-bold text-amber-400">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Existing Coupon Review Required</span>
              </div>
              <ul className="space-y-2">
                {ruleMismatches.map((w) => (
                  <li
                    key={`${w.tierIndex}-${w.code}`}
                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-lg bg-background/60 p-2.5 border border-border"
                  >
                    <span className="text-foreground/90">{w.reason}</span>
                    {w.coupon ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onEditExistingCoupon(w.coupon!)}
                        className="h-7 rounded-lg text-[11px] shrink-0 gap-1"
                      >
                        <Edit2 className="h-3 w-3" />
                        Review &amp; Edit {w.code}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const targetTier = tiers[w.tierIndex];
                          if (!targetTier) return;
                          onCreateSuggestedCoupon({
                            code: w.code,
                            name: `Tier ${targetTier.discountPercentage}% Off (${formatInrAmount(targetTier.minSubtotal)}+)`,
                            discountPercentage: targetTier.discountPercentage,
                            minimumOrderValue: targetTier.minSubtotal,
                            maximumDiscount: targetTier.maximumDiscount,
                          });
                        }}
                        className="h-7 rounded-lg text-[11px] shrink-0 gap-1"
                      >
                        <Plus className="h-3 w-3" />
                        Create {w.code}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {tiers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-8 text-center">
              <p className="text-sm font-medium text-muted-foreground">
                No tiers configured yet. Add a tier or click &ldquo;Load Draft Preset&rdquo;.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {tiers.map((tier, idx) => (
                <div
                  key={tier.id || idx}
                  className="grid sm:grid-cols-[120px_110px_120px_1fr_auto] gap-3 items-end rounded-xl border border-border bg-secondary/20 p-3.5"
                >
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Min Subtotal (₹)</Label>
                    <Input
                      type="number"
                      min={1}
                      step="1"
                      value={tier.minSubtotal || ""}
                      onChange={(e) =>
                        updateTierRow(idx, { minSubtotal: Number(e.target.value || 0) })
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Discount (%)</Label>
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      step="0.5"
                      value={tier.discountPercentage || ""}
                      onChange={(e) =>
                        updateTierRow(idx, { discountPercentage: Number(e.target.value || 0) })
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Max Cap (₹)</Label>
                    <Input
                      type="number"
                      min={1}
                      value={tier.maximumDiscount ?? ""}
                      placeholder="No cap"
                      onChange={(e) =>
                        updateTierRow(idx, {
                          maximumDiscount: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">
                      Linked Coupon Code (Pick Existing or Type)
                    </Label>
                    <div className="flex gap-1.5">
                      <Input
                        value={tier.couponCode}
                        onChange={(e) =>
                          updateTierRow(idx, {
                            couponCode: normalizeCouponCode(e.target.value),
                            couponId:
                              couponByCodeMap.get(normalizeCouponCode(e.target.value))?.id ?? null,
                          })
                        }
                        placeholder="RIO10"
                        className="font-mono uppercase font-bold"
                        list={`tier-coupons-list-${idx}`}
                      />
                      <datalist id={`tier-coupons-list-${idx}`}>
                        {activeNonArchivedCoupons.map((c) => (
                          <option key={c.id} value={c.code}>
                            {c.name} ({c.discountValue}
                            {c.discountType === "percentage" ? "%" : "₹"} off)
                          </option>
                        ))}
                      </datalist>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeTierRow(idx)}
                    className="h-9 w-9 p-0 text-muted-foreground hover:text-destructive"
                    title="Remove tier"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* CATEGORY & PRODUCT EXCLUSIONS */}
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-sm">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
              Tier Eligibility &amp; Exclusions
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Leave categories empty to apply tiers to all merchandise categories except excluded items.
            </p>
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-semibold">
              Eligible Categories ({eligibleCategories.length === 0 ? "All Categories" : `${eligibleCategories.length} selected`})
            </Label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {availableCategories.map((cat) => {
                const checked = eligibleCategories.includes(cat);
                return (
                  <label
                    key={cat}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                      checked
                        ? "border-brand-red bg-brand-red/10 text-foreground font-semibold"
                        : "border-border bg-secondary/20 text-muted-foreground"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setEligibleCategories([...eligibleCategories, cat]);
                        } else {
                          setEligibleCategories(eligibleCategories.filter((c) => c !== cat));
                        }
                      }}
                    />
                    <span className="truncate">{cat}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold">
                Excluded Products ({excludedProductIds.length} excluded)
              </Label>
              {excludedProductIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setExcludedProductIds([])}
                  className="text-[11px] text-muted-foreground hover:text-destructive"
                >
                  Clear exclusions
                </button>
              )}
            </div>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={excludedSearch}
                onChange={(e) => setExcludedSearch(e.target.value)}
                placeholder="Search products to exclude from tier progress…"
                className="pl-8 h-9 text-xs"
              />
            </div>
            <div className="max-h-44 overflow-y-auto rounded-xl border border-border divide-y divide-border bg-secondary/10">
              {filteredProducts.map((p) => {
                const excluded = excludedProductIds.includes(p.id);
                return (
                  <label
                    key={p.id}
                    className="flex items-center justify-between px-3 py-2 text-xs hover:bg-secondary/30 cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={excluded}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setExcludedProductIds([...excludedProductIds, p.id]);
                          } else {
                            setExcludedProductIds(
                              excludedProductIds.filter((id) => id !== p.id),
                            );
                          }
                        }}
                      />
                      <span className="truncate font-medium">{p.name}</span>
                    </span>
                    <span className="text-[11px] text-muted-foreground shrink-0 ml-2">
                      {p.category || "—"}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button
              type="submit"
              disabled={saveMut.isPending || !validation.valid}
              className="rounded-xl font-semibold gap-2 px-6"
            >
              <CheckCircle2 className="h-4 w-4" />
              {saveMut.isPending
                ? "Saving Tier Campaign…"
                : isEnabled
                  ? "Save & Publish Tier Campaign"
                  : "Save Tier Draft"}
            </Button>
          </div>
        </div>
      </div>

      {/* RIGHT: Sticky Storefront Preview */}
      <div className="xl:sticky xl:top-4 space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-bold">Storefront Tier Preview</h3>
          </div>
          <span className="text-[11px] text-muted-foreground">Paise-exact simulation</span>
        </div>

        <div className="space-y-2 rounded-xl border border-border bg-secondary/20 p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground font-medium">Simulated Eligible Bag</span>
            <span className="font-mono font-bold text-foreground">
              {formatInrAmount(previewBagSubtotal)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={3000}
            step={1}
            value={previewBagSubtotal}
            onChange={(e) => setPreviewBagSubtotal(Number(e.target.value))}
            className="w-full accent-emerald-500"
          />
          <div className="flex flex-wrap gap-1.5 pt-1">
            {[0, 698.99, 699, 1398, 2097].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setPreviewBagSubtotal(val)}
                className={`rounded-lg border px-2 py-1 text-[11px] font-mono transition-colors ${
                  Math.abs(previewBagSubtotal - val) < 0.01
                    ? "border-emerald-500 bg-emerald-500/15 text-emerald-400 font-bold"
                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                {formatInrAmount(val)}
              </button>
            ))}
          </div>
        </div>

        {/* White Storefront Canvas Preview */}
        <div className="rounded-xl border border-zinc-200 bg-white p-4 text-zinc-900 space-y-3 shadow-inner">
          {showProgressBar && previewEvaluation.tiers.length > 0 ? (
            <TierProgressBar evaluation={previewEvaluation} />
          ) : (
            <p className="text-xs text-zinc-500 text-center py-3">
              Progress bar preview appears here once tiers are configured.
            </p>
          )}

          {previewTicketOffer && (
            <CouponTicketCard
              offer={previewTicketOffer}
              tierEvaluation={null}
              totalOfferCount={Math.max(1, tiers.length)}
              cutoutBgColor="#FFFFFF"
              isPreview
            />
          )}
        </div>
      </div>
    </form>
  );
}
