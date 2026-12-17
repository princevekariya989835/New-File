import { useEffect, useMemo, useState } from "react";
import { createLazyFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  BarChart3,
  Edit3,
  Eye,
  Layers,
  MousePointerClick,
  PackageCheck,
  Plus,
  Save,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  TrendingUp,
} from "lucide-react";
import {
  adminDeleteCategoryRule,
  adminGetRecommendationAnalytics,
  adminGetRecommendationSettings,
  adminListAvailableCategoriesForRules,
  adminListCategoryRules,
  adminSaveCategoryRule,
  adminSaveRecommendationSettings,
  DEFAULT_BAG_RECOMMENDATION_SETTINGS,
  getSmartBagRecommendations,
  type BagCategoryRule,
  type EmptyBagMode,
  type EmptyBagPriority,
  type SaveBagCategoryRuleInput,
  type SmartBagRecommendationsResponse,
} from "@/lib/recommendations.functions";
import { adminListProducts } from "@/lib/admin.functions";
import { formatPrice } from "@/lib/catalog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createLazyFileRoute("/_authenticated/admin/recommendations")({
  component: AdminBagRecommendationsPage,
});

function AdminBagRecommendationsPage() {
  const qc = useQueryClient();
  const getSettingsFn = useServerFn(adminGetRecommendationSettings);
  const saveSettingsFn = useServerFn(adminSaveRecommendationSettings);
  const listRulesFn = useServerFn(adminListCategoryRules);
  const saveRuleFn = useServerFn(adminSaveCategoryRule);
  const deleteRuleFn = useServerFn(adminDeleteCategoryRule);
  const getAnalyticsFn = useServerFn(adminGetRecommendationAnalytics);
  const listCatsFn = useServerFn(adminListAvailableCategoriesForRules);
  const listProductsFn = useServerFn(adminListProducts);
  const previewRecsFn = useServerFn(getSmartBagRecommendations);

  const { data: savedSettings, isLoading: loadingSettings } = useQuery({
    queryKey: ["admin", "bag-rec-settings"],
    queryFn: () => getSettingsFn(),
  });

  const { data: rules = [], isLoading: loadingRules } = useQuery({
    queryKey: ["admin", "bag-rec-rules"],
    queryFn: () => listRulesFn(),
  });

  const { data: analytics } = useQuery({
    queryKey: ["admin", "bag-rec-analytics"],
    queryFn: () => getAnalyticsFn(),
  });

  const { data: dbCategories = [] } = useQuery({
    queryKey: ["admin", "bag-rec-categories"],
    queryFn: () => listCatsFn(),
    staleTime: 60_000,
  });

  const { data: products = [] } = useQuery({
    queryKey: ["admin", "bag-rec-products"],
    queryFn: () => listProductsFn(),
    staleTime: 60_000,
  });

  // Settings form state
  const [enableEmptyBag, setEnableEmptyBag] = useState(true);
  const [enableCrossSell, setEnableCrossSell] = useState(true);
  const [emptyHeading, setEmptyHeading] = useState(
    DEFAULT_BAG_RECOMMENDATION_SETTINGS.emptyBagHeading,
  );
  const [emptySubheading, setEmptySubheading] = useState(
    DEFAULT_BAG_RECOMMENDATION_SETTINGS.emptyBagSubheading,
  );
  const [emptyMode, setEmptyMode] = useState<EmptyBagMode>("auto");
  const [emptyPriority, setEmptyPriority] = useState<EmptyBagPriority>("balanced");
  const [manualProductIds, setManualProductIds] = useState<string[]>([]);
  const [manualProductSearch, setManualProductSearch] = useState("");
  const [maxProducts, setMaxProducts] = useState<number>(8);
  const [enableQuickAdd, setEnableQuickAdd] = useState(true);

  const [teeHeading, setTeeHeading] = useState(
    DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellTeeHeading,
  );
  const [teeSubheading, setTeeSubheading] = useState(
    DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellTeeSubheading,
  );
  const [denimHeading, setDenimHeading] = useState(
    DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellDenimHeading,
  );
  const [denimSubheading, setDenimSubheading] = useState(
    DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellDenimSubheading,
  );
  const [bothHeading, setBothHeading] = useState(
    DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellBothHeading,
  );
  const [bothSubheading, setBothSubheading] = useState(
    DEFAULT_BAG_RECOMMENDATION_SETTINGS.crossSellBothSubheading,
  );

  // Rule dialog state
  const [ruleDialogOpen, setRuleDialogOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState("");
  const [ruleTriggerSlugs, setRuleTriggerSlugs] = useState<string[]>([]);
  const [ruleTriggerKw, setRuleTriggerKw] = useState("");
  const [ruleTargetSlugs, setRuleTargetSlugs] = useState<string[]>([]);
  const [ruleTargetKw, setRuleTargetKw] = useState("");
  const [ruleHeading, setRuleHeading] = useState("");
  const [ruleSubheading, setRuleSubheading] = useState("");
  const [rulePriority, setRulePriority] = useState<number>(30);
  const [ruleActive, setRuleActive] = useState(true);

  // Scenario preview state
  const [previewScenario, setPreviewScenario] = useState<"empty" | "tee" | "denim" | "both">(
    "empty",
  );

  useEffect(() => {
    if (!savedSettings) return;
    setEnableEmptyBag(savedSettings.enableEmptyBagRecommendations);
    setEnableCrossSell(savedSettings.enableCrossSelling);
    setEmptyHeading(savedSettings.emptyBagHeading);
    setEmptySubheading(savedSettings.emptyBagSubheading);
    setEmptyMode(savedSettings.emptyBagMode);
    setEmptyPriority(savedSettings.emptyBagPriority);
    setManualProductIds(savedSettings.manualEmptyProductIds || []);
    setMaxProducts(savedSettings.maxProducts || 8);
    setEnableQuickAdd(savedSettings.enableQuickAdd);
    setTeeHeading(savedSettings.crossSellTeeHeading);
    setTeeSubheading(savedSettings.crossSellTeeSubheading);
    setDenimHeading(savedSettings.crossSellDenimHeading);
    setDenimSubheading(savedSettings.crossSellDenimSubheading);
    setBothHeading(savedSettings.crossSellBothHeading);
    setBothSubheading(savedSettings.crossSellBothSubheading);
  }, [savedSettings]);

  const activeCatalogProducts = useMemo(
    () =>
      products.filter(
        (p) =>
          p?.status === "ACTIVE" &&
          Number(p?.totalInventory ?? 0) > 0 &&
          !(Array.isArray(p?.tags) && p.tags.includes("__archived")),
      ),
    [products],
  );

  const sampleTeeProduct = useMemo(
    () =>
      activeCatalogProducts.find(
        (p) =>
          String(p.category || "")
            .toLowerCase()
            .includes("tee") ||
          String(p.name || "")
            .toLowerCase()
            .includes("tee"),
      ) || null,
    [activeCatalogProducts],
  );

  const sampleDenimProduct = useMemo(
    () =>
      activeCatalogProducts.find(
        (p) =>
          String(p.category || "")
            .toLowerCase()
            .includes("denim") ||
          String(p.name || "")
            .toLowerCase()
            .includes("denim") ||
          String(p.name || "")
            .toLowerCase()
            .includes("jeans"),
      ) || null,
    [activeCatalogProducts],
  );

  const { data: previewResult, refetch: refetchPreview } =
    useQuery<SmartBagRecommendationsResponse>({
      queryKey: [
        "admin",
        "bag-rec-preview",
        previewScenario,
        sampleTeeProduct?.id || "none",
        sampleDenimProduct?.id || "none",
      ],
      queryFn: () => {
        const bagItems =
          previewScenario === "empty"
            ? []
            : previewScenario === "tee"
              ? [
                  {
                    productId: sampleTeeProduct?.id || "sample-tee",
                    productHandle: sampleTeeProduct?.slug || "sample-tee",
                    productTitle: sampleTeeProduct?.name || "Oversized Graphic Tee",
                    productType: sampleTeeProduct?.category || "Oversized Tees",
                    selectedOptions: [{ name: "Size", value: "L" }],
                  },
                ]
              : previewScenario === "denim"
                ? [
                    {
                      productId: sampleDenimProduct?.id || "sample-denim",
                      productHandle: sampleDenimProduct?.slug || "sample-denim",
                      productTitle: sampleDenimProduct?.name || "Baggy Washed Denim",
                      productType: sampleDenimProduct?.category || "Denim",
                      selectedOptions: [{ name: "Size", value: "32" }],
                    },
                  ]
                : [
                    {
                      productId: sampleTeeProduct?.id || "sample-tee",
                      productHandle: sampleTeeProduct?.slug || "sample-tee",
                      productTitle: sampleTeeProduct?.name || "Oversized Graphic Tee",
                      productType: sampleTeeProduct?.category || "Oversized Tees",
                      selectedOptions: [{ name: "Size", value: "L" }],
                    },
                    {
                      productId: sampleDenimProduct?.id || "sample-denim",
                      productHandle: sampleDenimProduct?.slug || "sample-denim",
                      productTitle: sampleDenimProduct?.name || "Baggy Washed Denim",
                      productType: sampleDenimProduct?.category || "Denim",
                      selectedOptions: [{ name: "Size", value: "32" }],
                    },
                  ];
        return previewRecsFn({ data: { bagItems } });
      },
      staleTime: 10_000,
    });

  const filteredManualPickerProducts = useMemo(() => {
    const q = manualProductSearch.trim().toLowerCase();
    return activeCatalogProducts
      .filter((p) =>
        !q
          ? true
          : String(p.name || "")
              .toLowerCase()
              .includes(q) ||
            String(p.category || "")
              .toLowerCase()
              .includes(q),
      )
      .slice(0, 30);
  }, [activeCatalogProducts, manualProductSearch]);

  const saveSettingsMutation = useMutation({
    mutationFn: () =>
      saveSettingsFn({
        data: {
          enableEmptyBagRecommendations: enableEmptyBag,
          enableCrossSelling: enableCrossSell,
          emptyBagHeading: emptyHeading,
          emptyBagSubheading: emptySubheading,
          emptyBagMode: emptyMode,
          emptyBagPriority: emptyPriority,
          manualEmptyProductIds: manualProductIds,
          maxProducts,
          enableQuickAdd,
          crossSellTeeHeading: teeHeading,
          crossSellTeeSubheading: teeSubheading,
          crossSellDenimHeading: denimHeading,
          crossSellDenimSubheading: denimSubheading,
          crossSellBothHeading: bothHeading,
          crossSellBothSubheading: bothSubheading,
        },
      }),
    onSuccess: (updated) => {
      qc.setQueryData(["admin", "bag-rec-settings"], updated);
      qc.invalidateQueries({ queryKey: ["public", "bag-recommendations"] });
      void refetchPreview();
      toast.success("Smart shopping bag recommendation settings saved.");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to save recommendation settings.");
    },
  });

  const saveRuleMutation = useMutation({
    mutationFn: (payload: SaveBagCategoryRuleInput) => saveRuleFn({ data: payload }),
    onSuccess: (updatedList) => {
      qc.setQueryData(["admin", "bag-rec-rules"], updatedList);
      qc.invalidateQueries({ queryKey: ["public", "bag-recommendations"] });
      setRuleDialogOpen(false);
      void refetchPreview();
      toast.success("Category cross-sell rule saved.");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to save category rule.");
    },
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (id: string) => deleteRuleFn({ data: { id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "bag-rec-rules"] });
      qc.invalidateQueries({ queryKey: ["public", "bag-recommendations"] });
      void refetchPreview();
      toast.success("Category rule deleted.");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to delete rule.");
    },
  });

  const openCreateRuleModal = () => {
    setEditingRuleId(null);
    setRuleName("");
    setRuleTriggerSlugs([]);
    setRuleTriggerKw("");
    setRuleTargetSlugs([]);
    setRuleTargetKw("");
    setRuleHeading("");
    setRuleSubheading("");
    setRulePriority(30);
    setRuleActive(true);
    setRuleDialogOpen(true);
  };

  const openEditRuleModal = (rule: BagCategoryRule) => {
    setEditingRuleId(rule.id);
    setRuleName(rule.name);
    setRuleTriggerSlugs(rule.triggerCategorySlugs || []);
    setRuleTriggerKw((rule.triggerKeywords || []).join(", "));
    setRuleTargetSlugs(rule.targetCategorySlugs || []);
    setRuleTargetKw((rule.targetKeywords || []).join(", "));
    setRuleHeading(rule.heading);
    setRuleSubheading(rule.subheading);
    setRulePriority(rule.priority);
    setRuleActive(rule.isActive);
    setRuleDialogOpen(true);
  };

  const toggleRuleActiveInline = (rule: BagCategoryRule) => {
    saveRuleMutation.mutate({
      id: rule.id,
      name: rule.name,
      triggerCategorySlugs: rule.triggerCategorySlugs,
      triggerKeywords: rule.triggerKeywords,
      targetCategorySlugs: rule.targetCategorySlugs,
      targetKeywords: rule.targetKeywords,
      heading: rule.heading,
      subheading: rule.subheading,
      priority: rule.priority,
      isActive: !rule.isActive,
    });
  };

  const toggleSlugSelection = (
    slug: string,
    setter: React.Dispatch<React.SetStateAction<string[]>>,
  ) => {
    setter((prev) => (prev.includes(slug) ? prev.filter((x) => x !== slug) : [...prev, slug]));
  };

  if (loadingSettings || loadingRules) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-brand-red" />
            Smart Bag Recommendations
          </h1>
          <p className="text-sm text-muted-foreground">
            Control empty-bag discovery, complementary cross-selling rules, Quick Add behavior, and
            revenue attribution.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => saveSettingsMutation.mutate()}
          disabled={saveSettingsMutation.isPending}
          className="rounded-xl gap-2 font-semibold self-start"
        >
          <Save className="h-4 w-4" />
          {saveSettingsMutation.isPending ? "Saving…" : "Save Settings"}
        </Button>
      </div>

      {/* Analytics KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Impressions</span>
            <Eye className="h-3.5 w-3.5" />
          </div>
          <p className="mt-1.5 text-2xl font-black tabular-nums">{analytics?.impressions ?? 0}</p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Product Clicks</span>
            <MousePointerClick className="h-3.5 w-3.5" />
          </div>
          <p className="mt-1.5 text-2xl font-black tabular-nums">{analytics?.clicks ?? 0}</p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Quick Add Clicks</span>
            <Plus className="h-3.5 w-3.5 text-brand-red" />
          </div>
          <p className="mt-1.5 text-2xl font-black tabular-nums">
            {analytics?.quickAddClicks ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Added to Bag</span>
            <ShoppingBag className="h-3.5 w-3.5 text-emerald-500" />
          </div>
          <p className="mt-1.5 text-2xl font-black tabular-nums">{analytics?.cartAdditions ?? 0}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {analytics?.cartConversionRate ?? 0}% conv.
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Attributed Orders</span>
            <PackageCheck className="h-3.5 w-3.5 text-emerald-500" />
          </div>
          <p className="mt-1.5 text-2xl font-black tabular-nums">
            {analytics?.ordersWithRecommendedProducts ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Attributed Revenue</span>
            <TrendingUp className="h-3.5 w-3.5 text-brand-red" />
          </div>
          <p className="mt-1.5 text-2xl font-black tabular-nums">
            {formatPrice(analytics?.revenueFromRecommendedProducts ?? 0, "INR")}
          </p>
        </div>
      </div>

      {analytics?.attributionMethod && (
        <p className="rounded-xl border border-border/70 bg-muted/25 px-4 py-2.5 text-xs text-muted-foreground">
          <strong className="text-foreground">Revenue Attribution Method:</strong>{" "}
          {analytics.attributionMethod}
        </p>
      )}

      {/* Main Layout: Settings Form + Live Scenario Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-6">
          {/* Behavior & Feature Controls */}
          <div className="rounded-2xl border border-border bg-card p-6 space-y-5 shadow-sm">
            <h2 className="text-base font-bold tracking-tight border-b border-border pb-3">
              General Behavior &amp; Copy Settings
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5">
                <Label htmlFor="rec-empty-switch" className="text-xs font-semibold cursor-pointer">
                  Empty-Bag Recs
                </Label>
                <Switch
                  id="rec-empty-switch"
                  checked={enableEmptyBag}
                  onCheckedChange={(v) => setEnableEmptyBag(Boolean(v))}
                />
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5">
                <Label htmlFor="rec-cross-switch" className="text-xs font-semibold cursor-pointer">
                  Cross-Selling
                </Label>
                <Switch
                  id="rec-cross-switch"
                  checked={enableCrossSell}
                  onCheckedChange={(v) => setEnableCrossSell(Boolean(v))}
                />
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5">
                <Label htmlFor="rec-qadd-switch" className="text-xs font-semibold cursor-pointer">
                  Enable Quick Add
                </Label>
                <Switch
                  id="rec-qadd-switch"
                  checked={enableQuickAdd}
                  onCheckedChange={(v) => setEnableQuickAdd(Boolean(v))}
                />
              </div>
            </div>

            {/* Empty Bag Strategy & Max Products */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="rec-empty-mode" className="text-xs font-bold">
                  Empty Bag Selection
                </Label>
                <select
                  id="rec-empty-mode"
                  value={emptyMode}
                  onChange={(e) => setEmptyMode(e.target.value as EmptyBagMode)}
                  className="w-full h-10 rounded-xl border border-border bg-background px-3 text-sm"
                >
                  <option value="auto">Auto (Store Ranking)</option>
                  <option value="manual">Manual Curated Picks</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rec-empty-priority" className="text-xs font-bold">
                  Auto Priority Strategy
                </Label>
                <select
                  id="rec-empty-priority"
                  value={emptyPriority}
                  disabled={emptyMode === "manual"}
                  onChange={(e) => setEmptyPriority(e.target.value as EmptyBagPriority)}
                  className="w-full h-10 rounded-xl border border-border bg-background px-3 text-sm disabled:opacity-50"
                >
                  <option value="balanced">Balanced (Featured + Best + New)</option>
                  <option value="featured">Featured Products First</option>
                  <option value="best_sellers">Best Sellers First</option>
                  <option value="new_arrivals">New Arrivals First</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rec-max-products" className="text-xs font-bold">
                  Max Products Shown
                </Label>
                <Input
                  id="rec-max-products"
                  type="number"
                  min={2}
                  max={16}
                  value={maxProducts}
                  onChange={(e) => setMaxProducts(Number(e.target.value) || 8)}
                  className="rounded-xl"
                />
              </div>
            </div>

            {emptyMode === "manual" && (
              <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="text-xs font-bold">
                    Curated Empty-Bag Products ({manualProductIds.length} selected)
                  </Label>
                  <div className="relative w-full sm:w-56">
                    <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                    <Input
                      value={manualProductSearch}
                      onChange={(e) => setManualProductSearch(e.target.value)}
                      placeholder="Search active products…"
                      className="h-8 pl-8 text-xs rounded-lg"
                    />
                  </div>
                </div>
                <div className="max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-1">
                  {filteredManualPickerProducts.map((p) => {
                    const selected = manualProductIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setManualProductIds((prev) =>
                            prev.includes(p.id)
                              ? prev.filter((id) => id !== p.id)
                              : [...prev, p.id],
                          )
                        }
                        className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                          selected
                            ? "border-brand-red bg-brand-red/10 font-semibold text-foreground"
                            : "border-border bg-background hover:bg-muted"
                        }`}
                      >
                        <span className="truncate">{p.name}</span>
                        <span className="text-[10px] text-muted-foreground shrink-0">
                          {p.category}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Headings & Subheadings */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Empty Bag Heading</Label>
                <Input
                  value={emptyHeading}
                  onChange={(e) => setEmptyHeading(e.target.value)}
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Empty Bag Supporting Text</Label>
                <Input
                  value={emptySubheading}
                  onChange={(e) => setEmptySubheading(e.target.value)}
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold">T-Shirt in Bag Heading</Label>
                <Input
                  value={teeHeading}
                  onChange={(e) => setTeeHeading(e.target.value)}
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">T-Shirt in Bag Subheading</Label>
                <Input
                  value={teeSubheading}
                  onChange={(e) => setTeeSubheading(e.target.value)}
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Denim in Bag Heading</Label>
                <Input
                  value={denimHeading}
                  onChange={(e) => setDenimHeading(e.target.value)}
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Denim in Bag Subheading</Label>
                <Input
                  value={denimSubheading}
                  onChange={(e) => setDenimSubheading(e.target.value)}
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Both Tee &amp; Denim Heading</Label>
                <Input
                  value={bothHeading}
                  onChange={(e) => setBothHeading(e.target.value)}
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Both Tee &amp; Denim Subheading</Label>
                <Input
                  value={bothSubheading}
                  onChange={(e) => setBothSubheading(e.target.value)}
                  className="rounded-xl"
                />
              </div>
            </div>
          </div>

          {/* Dynamic Category Cross-Sell Rules */}
          <div className="rounded-2xl border border-border bg-card p-6 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="text-base font-bold tracking-tight flex items-center gap-2">
                  <Layers className="h-4 w-4 text-brand-red" />
                  Dynamic Category Recommendation Rules
                </h2>
                <p className="text-xs text-muted-foreground">
                  Configure cross-sell rules dynamically across existing and future store
                  categories.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={openCreateRuleModal}
                className="rounded-xl gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" /> Add Rule
              </Button>
            </div>

            <div className="space-y-3">
              {rules.map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-xl border border-border p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm">{rule.name}</span>
                      <Badge variant={rule.isActive ? "default" : "secondary"}>
                        {rule.isActive ? "Active" : "Paused"}
                      </Badge>
                      <span className="text-[11px] text-muted-foreground">
                        Priority #{rule.priority}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Trigger:{" "}
                      {[...rule.triggerCategorySlugs, ...rule.triggerKeywords]
                        .slice(0, 5)
                        .join(", ")}{" "}
                      → Target:{" "}
                      {[...rule.targetCategorySlugs, ...rule.targetKeywords].slice(0, 5).join(", ")}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Switch
                      checked={rule.isActive}
                      onCheckedChange={() => toggleRuleActiveInline(rule)}
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => openEditRuleModal(rule)}
                      aria-label={`Edit ${rule.name}`}
                    >
                      <Edit3 className="h-4 w-4" />
                    </Button>
                    {rule.id !== "rule_tees_to_denim" && rule.id !== "rule_denim_to_tees" && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        onClick={() => deleteRuleMutation.mutate(rule.id)}
                        aria-label={`Delete ${rule.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Top Attributed Products Table */}
          {analytics && analytics.topProducts.length > 0 && (
            <div className="rounded-2xl border border-border bg-card p-6 space-y-4 shadow-sm">
              <h2 className="text-base font-bold tracking-tight flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-brand-red" />
                Top Recommended Products Performance
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border text-left text-muted-foreground">
                      <th className="py-2 pr-3 font-semibold">Product</th>
                      <th className="py-2 px-2 font-semibold text-right">Clicks</th>
                      <th className="py-2 px-2 font-semibold text-right">Bag Adds</th>
                      <th className="py-2 px-2 font-semibold text-right">Orders</th>
                      <th className="py-2 pl-2 font-semibold text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.topProducts.map((row) => (
                      <tr key={row.productId} className="border-b border-border/50 last:border-0">
                        <td className="py-2.5 pr-3 font-medium">{row.productTitle}</td>
                        <td className="py-2.5 px-2 text-right tabular-nums">{row.clicks}</td>
                        <td className="py-2.5 px-2 text-right tabular-nums">{row.cartAdditions}</td>
                        <td className="py-2.5 px-2 text-right tabular-nums">{row.purchases}</td>
                        <td className="py-2.5 pl-2 text-right font-semibold tabular-nums">
                          {formatPrice(row.revenue, "INR")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Live Scenario Simulator */}
        <div className="lg:col-span-5 lg:sticky lg:top-20 rounded-2xl border border-border bg-secondary/20 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              Live Bag Scenario Preview
            </h3>
            {previewResult?.matchedRuleName && (
              <Badge variant="outline" className="text-[10px]">
                Rule: {previewResult.matchedRuleName}
              </Badge>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "empty", label: "Empty Bag" },
                { id: "tee", label: "Bag Has T-Shirt" },
                { id: "denim", label: "Bag Has Denim" },
                { id: "both", label: "Bag Has Both" },
              ] as const
            ).map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setPreviewScenario(sc.id)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  previewScenario === sc.id
                    ? "border-black bg-black text-white"
                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>

          {previewResult?.hidden ? (
            <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
              Section is hidden for this scenario or zero eligible in-stock products are available.
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-card p-4 space-y-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-brand-red">
                  {previewResult?.contextType}
                </p>
                <h4 className="font-display text-base font-black uppercase tracking-tight">
                  {previewResult?.heading}
                </h4>
                <p className="text-xs text-muted-foreground">{previewResult?.subheading}</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {(previewResult?.products || []).slice(0, 4).map((p) => (
                  <div
                    key={p.node.id}
                    className="rounded-lg border border-border/80 overflow-hidden bg-background"
                  >
                    <div className="aspect-[3/4] bg-secondary overflow-hidden">
                      {p.node.images?.edges?.[0]?.node?.url && (
                        <img
                          src={p.node.images.edges[0].node.url}
                          alt={p.node.title}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="p-2 space-y-0.5">
                      <p className="text-[10px] uppercase text-muted-foreground truncate">
                        {p.node.productType}
                      </p>
                      <p className="text-xs font-semibold line-clamp-1">{p.node.title}</p>
                      <p className="text-xs font-bold">
                        {formatPrice(p.node.priceRange.minVariantPrice.amount, "INR")}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Category Rule Dialog */}
      <Dialog open={ruleDialogOpen} onOpenChange={setRuleDialogOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingRuleId ? "Edit Category Rule" : "Add Category Rule"}</DialogTitle>
            <DialogDescription>
              When the shopping bag matches trigger categories or keywords, recommend products from
              target categories.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2 space-y-1.5">
                <Label className="text-xs font-bold">Rule Name *</Label>
                <Input
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="e.g., Hoodies -> Cargo Denim"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Priority</Label>
                <Input
                  type="number"
                  min={1}
                  max={999}
                  value={rulePriority}
                  onChange={(e) => setRulePriority(Number(e.target.value) || 30)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Trigger Categories (In Bag)</Label>
              <div className="flex flex-wrap gap-1.5">
                {dbCategories.map((cat) => {
                  const selected = ruleTriggerSlugs.includes(cat.slug);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => toggleSlugSelection(cat.slug, setRuleTriggerSlugs)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                        selected
                          ? "border-black bg-black text-white"
                          : "border-border bg-background text-muted-foreground"
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
              <Input
                value={ruleTriggerKw}
                onChange={(e) => setRuleTriggerKw(e.target.value)}
                placeholder="Additional trigger keywords (comma-separated, e.g., hoodie, jacket)"
                className="text-xs mt-1.5"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Target Categories (Recommended)</Label>
              <div className="flex flex-wrap gap-1.5">
                {dbCategories.map((cat) => {
                  const selected = ruleTargetSlugs.includes(cat.slug);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => toggleSlugSelection(cat.slug, setRuleTargetSlugs)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                        selected
                          ? "border-brand-red bg-brand-red text-white"
                          : "border-border bg-background text-muted-foreground"
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
              <Input
                value={ruleTargetKw}
                onChange={(e) => setRuleTargetKw(e.target.value)}
                placeholder="Additional target keywords (comma-separated, e.g., denim, jeans)"
                className="text-xs mt-1.5"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Recommendation Heading *</Label>
                <Input
                  value={ruleHeading}
                  onChange={(e) => setRuleHeading(e.target.value)}
                  placeholder="Complete Your Look"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Subheading</Label>
                <Input
                  value={ruleSubheading}
                  onChange={(e) => setRuleSubheading(e.target.value)}
                  placeholder="Curated fits to match your selection."
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5">
              <Label className="text-xs font-semibold">Rule Active</Label>
              <Switch checked={ruleActive} onCheckedChange={(v) => setRuleActive(Boolean(v))} />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRuleDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={saveRuleMutation.isPending}
              onClick={() =>
                saveRuleMutation.mutate({
                  id: editingRuleId,
                  name: ruleName,
                  triggerCategorySlugs: ruleTriggerSlugs,
                  triggerKeywords: ruleTriggerKw
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                  targetCategorySlugs: ruleTargetSlugs,
                  targetKeywords: ruleTargetKw
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                  heading: ruleHeading,
                  subheading: ruleSubheading,
                  priority: rulePriority,
                  isActive: ruleActive,
                })
              }
            >
              {saveRuleMutation.isPending ? "Saving…" : "Save Rule"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
