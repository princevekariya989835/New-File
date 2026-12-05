import { createLazyFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  adminCreateBundle,
  adminDeleteBundle,
  adminListBundles,
  adminToggleBundle,
  adminUpdateBundle,
  type BundleUpsertInput,
  type ProductBundlePublic,
} from "@/lib/bundles.functions";
import { adminListProducts, type AdminProduct } from "@/lib/admin.functions";
import { uploadProductImage } from "@/lib/product-images";
import { computeBundlePricing } from "@/lib/promotions";
import { broadcastCatalogUpdate } from "@/lib/catalog-sync";
import { money } from "@/components/admin/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ArrowLeft,
  ImagePlus,
  Layers,
  Loader2,
  Package,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

export const Route = createLazyFileRoute("/_authenticated/admin/bundles")({
  component: BundlesAdminPage,
});

interface SearchableProductSelectProps {
  label: string;
  products: AdminProduct[];
  selectedId: string;
  onSelect: (id: string) => void;
  placeholder: string;
  hint?: string;
}

function SearchableProductSelect({
  label,
  products,
  selectedId,
  onSelect,
  placeholder,
  hint,
}: SearchableProductSelectProps) {
  const [filterText, setFilterText] = useState("");
  const selected = products.find((p) => p.id === selectedId) || null;

  const filtered = useMemo(() => {
    const q = filterText.toLowerCase().trim();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q) ||
        (p.fit || "").toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q),
    );
  }, [products, filterText]);

  return (
    <div className="space-y-2 rounded-xl border border-border/80 bg-card/60 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs font-bold uppercase tracking-wider">{label}</Label>
        {selected && (
          <span className="text-xs font-bold text-brand-red">{money(selected.price)}</span>
        )}
      </div>

      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder={placeholder}
          className="h-8 pl-8 text-xs"
        />
        {filterText && (
          <button
            type="button"
            onClick={() => setFilterText("")}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <select
        value={selectedId}
        onChange={(e) => onSelect(e.target.value)}
        className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs font-medium shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        required
      >
        <option value="">-- Choose Product ({filtered.length}) --</option>
        {filtered.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title} · ₹{p.price}
            {p.category ? ` (${p.category}${p.fit ? ` · ${p.fit}` : ""})` : ""}
          </option>
        ))}
      </select>

      {selected ? (
        <div className="flex items-center gap-2.5 rounded-lg border bg-background p-2">
          <img
            src={selected.images?.[0] || "/placeholder-tee.jpg"}
            alt={selected.title}
            className="h-11 w-9 shrink-0 rounded object-cover bg-zinc-900"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold">{selected.title}</p>
            <p className="text-[11px] text-muted-foreground">
              {selected.category || "Apparel"}
              {selected.fit ? ` · ${selected.fit}` : ""} · Stock: {selected.totalInventory}
            </p>
          </div>
        </div>
      ) : (
        hint && <p className="text-[11px] text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

type BundleFormState = {
  title: string;
  topProductId: string;
  bottomProductId: string;
  discountType: "percentage" | "fixed_price";
  discountValue: string;
  coverImageUrl: string;
  isActive: boolean;
  featuredOnHome: boolean;
  displayOrder: string;
};

const DEFAULT_BUNDLE_FORM: BundleFormState = {
  title: "",
  topProductId: "",
  bottomProductId: "",
  discountType: "percentage",
  discountValue: "15",
  coverImageUrl: "",
  isActive: true,
  featuredOnHome: true,
  displayOrder: "0",
};

function BundlesAdminPage() {
  const qc = useQueryClient();
  const listBundlesFn = useServerFn(adminListBundles);
  const listProductsFn = useServerFn(adminListProducts);
  const createBundleFn = useServerFn(adminCreateBundle);
  const updateBundleFn = useServerFn(adminUpdateBundle);
  const toggleBundleFn = useServerFn(adminToggleBundle);
  const deleteBundleFn = useServerFn(adminDeleteBundle);

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ProductBundlePublic | null>(null);
  const [form, setForm] = useState<BundleFormState>(DEFAULT_BUNDLE_FORM);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ProductBundlePublic | null>(null);

  const bundlesQuery = useQuery<ProductBundlePublic[]>({
    queryKey: ["admin", "bundles"],
    queryFn: () => listBundlesFn(),
  });

  const productsQuery = useQuery<AdminProduct[]>({
    queryKey: ["admin", "products"],
    queryFn: () => listProductsFn({}),
  });

  const bundles = useMemo(() => bundlesQuery.data || [], [bundlesQuery.data]);
  const allProducts = useMemo(() => productsQuery.data || [], [productsQuery.data]);

  // Prioritize Tees for Top selector & Denim for Bottom selector
  const topCandidates = useMemo(() => {
    return [...allProducts].sort((a, b) => {
      const aIsDenim =
        (a.category || "").toLowerCase() === "denim" ||
        (a.collection || "").toLowerCase() === "denim";
      const bIsDenim =
        (b.category || "").toLowerCase() === "denim" ||
        (b.collection || "").toLowerCase() === "denim";
      if (aIsDenim !== bIsDenim) return aIsDenim ? 1 : -1;
      return a.title.localeCompare(b.title);
    });
  }, [allProducts]);

  const bottomCandidates = useMemo(() => {
    return [...allProducts].sort((a, b) => {
      const aIsDenim =
        (a.category || "").toLowerCase() === "denim" ||
        (a.collection || "").toLowerCase() === "denim";
      const bIsDenim =
        (b.category || "").toLowerCase() === "denim" ||
        (b.collection || "").toLowerCase() === "denim";
      if (aIsDenim !== bIsDenim) return aIsDenim ? -1 : 1;
      return a.title.localeCompare(b.title);
    });
  }, [allProducts]);

  const selectedTop = allProducts.find((p) => p.id === form.topProductId);
  const selectedBottom = allProducts.find((p) => p.id === form.bottomProductId);
  const livePricing = computeBundlePricing(
    Number(selectedTop?.price ?? 0),
    Number(selectedBottom?.price ?? 0),
    form.discountType,
    Number(form.discountValue) || 0,
  );

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ["admin", "bundles"] });
    qc.invalidateQueries({ queryKey: ["public", "active-bundles"] });
    qc.invalidateQueries({ queryKey: ["public", "home-bundles"] });
    qc.invalidateQueries({ queryKey: ["public", "product-bundles"] });
    broadcastCatalogUpdate({
      type: "PRODUCT_UPDATED",
      productId: "bundles",
      timestamp: Date.now(),
    });
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      const payload: BundleUpsertInput = {
        title: form.title.trim(),
        topProductId: form.topProductId,
        bottomProductId: form.bottomProductId,
        discountType: form.discountType,
        discountValue: Number(form.discountValue) || 0,
        coverImageUrl: form.coverImageUrl.trim() || null,
        isActive: form.isActive,
        featuredOnHome: form.featuredOnHome,
        displayOrder: Number(form.displayOrder) || 0,
      };
      if (editing) {
        return updateBundleFn({ data: { ...payload, id: editing.id } });
      }
      return createBundleFn({ data: payload });
    },
    onSuccess: () => {
      toast.success(editing ? "Bundle updated successfully" : "Bundle created successfully");
      setCreating(false);
      setEditing(null);
      setForm(DEFAULT_BUNDLE_FORM);
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to save bundle");
    },
  });

  const toggleMut = useMutation({
    mutationFn: (vars: { id: string; isActive?: boolean; featuredOnHome?: boolean }) =>
      toggleBundleFn({ data: vars }),
    onSuccess: () => {
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to toggle bundle setting");
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteBundleFn({ data: { id } }),
    onSuccess: () => {
      toast.success("Bundle deleted");
      setDeleteTarget(null);
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to delete bundle");
    },
  });

  const startCreate = () => {
    setEditing(null);
    setForm(DEFAULT_BUNDLE_FORM);
    setCreating(true);
  };

  const startEdit = (b: ProductBundlePublic) => {
    setCreating(false);
    setEditing(b);
    setForm({
      title: b.title,
      topProductId: b.topProductId,
      bottomProductId: b.bottomProductId,
      discountType: b.discountType,
      discountValue: String(b.discountValue),
      coverImageUrl: b.coverImageUrl || "",
      isActive: b.isActive,
      featuredOnHome: b.featuredOnHome,
      displayOrder: String(b.displayOrder ?? 0),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    try {
      const url = await uploadProductImage(file);
      setForm((f) => ({ ...f, coverImageUrl: url }));
      toast.success("Lookbook cover uploaded");
    } catch (err: any) {
      toast.error(err?.message || "Cover upload failed");
    } finally {
      setUploadingCover(false);
      e.target.value = "";
    }
  };

  const visibleBundles = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return bundles;
    return bundles.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.topProduct.title.toLowerCase().includes(q) ||
        b.bottomProduct.title.toLowerCase().includes(q),
    );
  }, [bundles, searchQuery]);

  const showForm = creating || Boolean(editing);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Link
              to="/admin/products"
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Products
            </Link>
          </div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Layers className="h-6 w-6 text-brand-red" />
            Pairs &amp; Complete-Fit Bundles
          </h1>
          <p className="text-sm text-muted-foreground">
            {bundles.length} bundle(s) · {bundles.filter((b) => b.isActive).length} active ·{" "}
            {bundles.filter((b) => b.isActive && b.featuredOnHome).length} featured on homepage
          </p>
        </div>

        {!showForm && (
          <Button
            onClick={startCreate}
            className="gap-2 bg-brand-red text-white hover:bg-brand-red/90 cursor-pointer"
          >
            <Plus className="h-4 w-4" /> New Pair / Bundle
          </Button>
        )}
      </div>

      {/* Create / Edit Bundle Form */}
      {showForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMut.mutate();
          }}
          className="space-y-5 rounded-2xl border border-border/80 bg-card p-5 md:p-6 shadow-sm"
        >
          <div className="flex items-center justify-between border-b pb-3">
            <h2 className="text-lg font-bold">
              {editing ? `Edit Bundle · ${editing.title}` : "Create New Pair & Save Bundle"}
            </h2>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setCreating(false);
                setEditing(null);
                setForm(DEFAULT_BUNDLE_FORM);
              }}
            >
              Cancel
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            <div className="sm:col-span-2">
              <Label className="text-xs font-semibold">Bundle Title *</Label>
              <Input
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="e.g. Zoro Oversized Tee + Raw Baggy Denim Fit"
                className="mt-1"
                required
              />
            </div>

            <div>
              <Label className="text-xs font-semibold">Display Priority</Label>
              <Input
                type="number"
                value={form.displayOrder}
                onChange={(e) => setForm((f) => ({ ...f, displayOrder: e.target.value }))}
                className="mt-1"
              />
            </div>
          </div>

          {/* Top & Bottom Searchable Pickers */}
          <div className="grid gap-4 md:grid-cols-2">
            <SearchableProductSelect
              label="Top Product (Tee / Apparel) *"
              products={topCandidates}
              selectedId={form.topProductId}
              onSelect={(id) => setForm((f) => ({ ...f, topProductId: id }))}
              placeholder="Search tops / graphic tees..."
              hint="Select the tee or top piece that anchors this outfit."
            />

            <SearchableProductSelect
              label="Bottom Product (Denim) *"
              products={bottomCandidates}
              selectedId={form.bottomProductId}
              onSelect={(id) => setForm((f) => ({ ...f, bottomProductId: id }))}
              placeholder="Search denim / bottoms..."
              hint="Denim products appear first. Select the paired bottom."
            />
          </div>

          {/* Discount Configuration + Live Pricing Preview */}
          <div className="grid gap-4 md:grid-cols-12 items-start">
            <div className="md:col-span-7 space-y-3 rounded-xl border border-border/80 bg-card/60 p-4">
              <Label className="text-xs font-bold uppercase tracking-wider">
                Discount Rule
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      discountType: "percentage",
                      discountValue: f.discountType === "percentage" ? f.discountValue : "15",
                    }))
                  }
                  className={`h-9 rounded-md border text-xs font-bold transition-colors cursor-pointer ${
                    form.discountType === "percentage"
                      ? "bg-foreground text-background border-foreground"
                      : "bg-background text-foreground border-input hover:bg-muted"
                  }`}
                >
                  Percentage Discount (%)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      discountType: "fixed_price",
                      discountValue:
                        f.discountType === "fixed_price"
                          ? f.discountValue
                          : String(Math.max(0, livePricing.finalPrice || 2499)),
                    }))
                  }
                  className={`h-9 rounded-md border text-xs font-bold transition-colors cursor-pointer ${
                    form.discountType === "fixed_price"
                      ? "bg-foreground text-background border-foreground"
                      : "bg-background text-foreground border-input hover:bg-muted"
                  }`}
                >
                  Fixed Bundle Price (₹)
                </button>
              </div>

              <div>
                <Label className="text-xs font-semibold">
                  {form.discountType === "percentage"
                    ? "Percentage Off (1 – 95%)"
                    : "Total Pair Price (₹)"}
                </Label>
                <Input
                  type="number"
                  min={1}
                  max={form.discountType === "percentage" ? 95 : 999999}
                  value={form.discountValue}
                  onChange={(e) => setForm((f) => ({ ...f, discountValue: e.target.value }))}
                  className="mt-1"
                  required
                />
              </div>

              {/* Cover Lookbook Image Upload */}
              <div className="pt-2 border-t space-y-2">
                <Label className="text-xs font-semibold">
                  Editorial Lookbook Cover Image (Optional — falls back to Side-by-Side Split)
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={form.coverImageUrl}
                    onChange={(e) => setForm((f) => ({ ...f, coverImageUrl: e.target.value }))}
                    placeholder="/api/media/... or https://..."
                    className="flex-1 min-w-[200px] text-xs"
                  />
                  <label className="inline-flex h-9 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-xs font-semibold hover:bg-muted cursor-pointer">
                    {uploadingCover ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" />
                    )}
                    Upload Cover
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleCoverUpload}
                      className="hidden"
                      disabled={uploadingCover}
                    />
                  </label>
                  {form.coverImageUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setForm((f) => ({ ...f, coverImageUrl: "" }))}
                      className="h-9 px-2 text-xs text-destructive"
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Live Preview Panel */}
            <div className="md:col-span-5 space-y-4 rounded-xl border border-brand-red/30 bg-brand-red/5 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-widest text-brand-red flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" /> Live Bundle Preview
                </span>
                {livePricing.savingsPct > 0 && (
                  <Badge className="bg-brand-red text-white text-[10px] font-black">
                    SAVE {livePricing.savingsPct}%
                  </Badge>
                )}
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>Top Price</span>
                  <span>{selectedTop ? money(selectedTop.price) : "₹0"}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Bottom Price</span>
                  <span>{selectedBottom ? money(selectedBottom.price) : "₹0"}</span>
                </div>
                <div className="flex justify-between font-semibold border-t pt-1.5">
                  <span>Regular Combined Total</span>
                  <span className="line-through text-muted-foreground">
                    {money(livePricing.combinedPrice)}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-600 font-semibold">
                  <span>Bundle Savings</span>
                  <span>-{money(livePricing.discountAmount)}</span>
                </div>
                <div className="flex justify-between text-base font-black text-brand-red border-t pt-2">
                  <span>Final Fit Price</span>
                  <span>{money(livePricing.finalPrice)}</span>
                </div>
              </div>

              <div className="space-y-2.5 border-t pt-3">
                <div className="flex items-center justify-between">
                  <Label htmlFor="bnd-active" className="text-xs font-semibold cursor-pointer">
                    Bundle Active (Applied in Bag &amp; PDP)
                  </Label>
                  <Switch
                    id="bnd-active"
                    checked={form.isActive}
                    onCheckedChange={(v) => setForm((f) => ({ ...f, isActive: v }))}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label htmlFor="bnd-home" className="text-xs font-semibold cursor-pointer">
                    Show on Homepage &quot;Pair and Save&quot;
                  </Label>
                  <Switch
                    id="bnd-home"
                    checked={form.featuredOnHome}
                    onCheckedChange={(v) => setForm((f) => ({ ...f, featuredOnHome: v }))}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCreating(false);
                setEditing(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saveMut.isPending}
              className="bg-brand-red text-white hover:bg-brand-red/90 cursor-pointer"
            >
              {saveMut.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editing ? "Save Changes" : "Create Pair & Save Bundle"}
            </Button>
          </div>
        </form>
      )}

      {/* Search Bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search bundles or product names..."
            className="pl-9 h-9 text-xs"
          />
        </div>
      </div>

      {/* Delete Confirm Dialog */}
      {deleteTarget && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            Delete bundle <strong>{deleteTarget.title}</strong>? Customers with items in bag will
            revert to regular individual item prices.
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleteMut.isPending}
              onClick={() => deleteMut.mutate(deleteTarget.id)}
            >
              {deleteMut.isPending ? "Deleting..." : "Confirm Delete"}
            </Button>
          </div>
        </div>
      )}

      {/* Bundle Cards List */}
      {bundlesQuery.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-56 w-full rounded-xl" />
          ))}
        </div>
      ) : visibleBundles.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-12 text-center space-y-3">
          <Package className="mx-auto h-10 w-10 text-muted-foreground/60" />
          <h3 className="text-base font-bold">No Pair &amp; Save Bundles Yet</h3>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Create curated Top Tee + Denim pairs with a percentage discount or fixed complete-fit
            price. Featured bundles appear automatically on your homepage and Tee product pages.
          </p>
          {!showForm && (
            <Button onClick={startCreate} className="mt-2 bg-brand-red text-white hover:bg-brand-red/90">
              <Plus className="mr-1.5 h-4 w-4" /> Create First Bundle
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {visibleBundles.map((b) => (
            <div
              key={b.id}
              className="rounded-2xl border bg-card overflow-hidden flex flex-col justify-between shadow-2xs"
            >
              <div className="flex gap-4 p-4">
                {/* Preview Thumb */}
                <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-zinc-950">
                  {b.coverImageUrl ? (
                    <img
                      src={b.coverImageUrl}
                      alt={b.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="grid grid-cols-2 h-full w-full gap-0.5 bg-zinc-900">
                      <img
                        src={b.topProduct.imageUrl}
                        alt={b.topProduct.title}
                        className="h-full w-full object-cover"
                      />
                      <img
                        src={b.bottomProduct.imageUrl}
                        alt={b.bottomProduct.title}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}
                  <span className="absolute top-1.5 left-1.5 rounded bg-brand-red px-1.5 py-0.5 text-[9px] font-black uppercase text-white">
                    SAVE {b.savingsPercentage}%
                  </span>
                </div>

                {/* Details */}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={b.isActive ? "default" : "secondary"} className="text-[10px]">
                      {b.isActive ? "Active" : "Paused"}
                    </Badge>
                    {b.featuredOnHome && (
                      <Badge
                        variant="outline"
                        className="text-[10px] border-brand-red/40 text-brand-red"
                      >
                        Homepage Showcase
                      </Badge>
                    )}
                  </div>

                  <h3 className="font-bold text-sm truncate">{b.title}</h3>
                  <p className="text-xs text-muted-foreground truncate">
                    <strong>Top:</strong> {b.topProduct.title} ({money(b.topProduct.price)})
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    <strong>Bottom:</strong> {b.bottomProduct.title} (
                    {money(b.bottomProduct.price)})
                  </p>

                  <div className="flex items-baseline gap-2 pt-1">
                    <span className="text-base font-black text-brand-red">
                      {money(b.finalBundlePrice)}
                    </span>
                    <span className="text-xs line-through text-muted-foreground">
                      {money(b.originalCombinedPrice)}
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-600">
                      (Save {money(b.savingsAmount)})
                    </span>
                  </div>
                </div>
              </div>

              {/* Quick Controls Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/20 px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <Switch
                      checked={b.isActive}
                      onCheckedChange={(checked) =>
                        toggleMut.mutate({ id: b.id, isActive: checked })
                      }
                    />
                    Active
                  </label>
                  <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <Switch
                      checked={b.featuredOnHome}
                      onCheckedChange={(checked) =>
                        toggleMut.mutate({ id: b.id, featuredOnHome: checked })
                      }
                    />
                    Homepage
                  </label>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1 text-xs cursor-pointer"
                    onClick={() => startEdit(b)}
                  >
                    <Pencil className="h-3 w-3" /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 w-8 p-0 text-destructive hover:bg-destructive/10 cursor-pointer"
                    onClick={() => setDeleteTarget(b)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
