import { createLazyFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, useEffect } from "react";
import { toast } from "sonner";
import {
  adminListProducts,
  adminDeleteProduct,
  adminSetProductStatus,
  adminCreateProduct,
  adminUpdateProduct,
  adminBulkUpdateDepartment,
  type AdminProduct,
} from "@/lib/admin.functions";
import { broadcastCatalogUpdate } from "@/lib/catalog-sync";
import { ARCHIVED_TAG, ProductForm } from "@/components/admin/product-ui";
import { money } from "@/components/admin/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ExternalLink,
  Layers,
  Pencil,
  Plus,
  Trash2,
  ArrowRightLeft,
  CheckSquare,
  Square,
  Check,
  X,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { AdminEraseDataButton } from "@/components/admin/admin-erase-dialog";

export const Route = createLazyFileRoute("/_authenticated/admin/products")({
  component: ProductsPage,
});

function ProductsPage() {
  const qc = useQueryClient();
  const listFn = useServerFn(adminListProducts);
  const deleteFn = useServerFn(adminDeleteProduct);
  const statusFn = useServerFn(adminSetProductStatus);
  const createFn = useServerFn(adminCreateProduct);
  const updateFn = useServerFn(adminUpdateProduct);
  const bulkDeptFn = useServerFn(adminBulkUpdateDepartment);

  const [editing, setEditing] = useState<AdminProduct | null>(null);
  const [creating, setCreating] = useState(false);
  const [deletingProduct, setDeletingProduct] = useState<AdminProduct | null>(null);
  const [search, setSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState<"ALL" | "men" | "women" | "unisex">("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "DRAFT">("ALL");
  const [stockFilter, setStockFilter] = useState<"ALL" | "IN_STOCK" | "OUT_OF_STOCK">("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [productionTypeFilter, setProductionTypeFilter] = useState<"ALL" | "dtf" | "embroidery">("ALL");
  const [colorFilter, setColorFilter] = useState("ALL");

  // Pagination state
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Bulk Selection State
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [bulkTargetDept, setBulkTargetDept] = useState<"men" | "women" | "unisex">("women");
  const [showBulkConfirm, setShowBulkConfirm] = useState(false);

  const productsQ = useQuery({
    queryKey: ["admin", "products"],
    queryFn: () => listFn(),
    staleTime: 1000 * 60,
    gcTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin", "products"] });
    qc.invalidateQueries({ queryKey: ["admin", "variants"] });
    qc.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    qc.invalidateQueries({ queryKey: ["admin-website-state"] });
    qc.invalidateQueries({ queryKey: ["products"] });
    qc.invalidateQueries({ queryKey: ["product"] });
    qc.invalidateQueries({ queryKey: ["website-config"] });
    setSelectedProductIds([]);
  };

  const del = useMutation({
    mutationFn: (productId: string) => deleteFn({ data: { productId } }),
    onSuccess: (res, productId) => {
      toast.success(
        res?.archived
          ? "Product archived (history preserved for existing orders)"
          : "Product deleted",
      );
      broadcastCatalogUpdate({ type: "PRODUCT_DELETED", productId, timestamp: Date.now() });
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleStatus = useMutation({
    mutationFn: (p: { productId: string; status: "ACTIVE" | "DRAFT" }) => statusFn({ data: p }),
    onSuccess: (_, variables) => {
      toast.success(variables.status === "ACTIVE" ? "Product published" : "Product moved to draft");
      broadcastCatalogUpdate({
        type: "PRODUCT_STATUS_CHANGED",
        productId: variables.productId,
        status: variables.status,
        timestamp: Date.now(),
      });
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const bulkTransferMut = useMutation({
    mutationFn: async ({ productIds, department }: { productIds: string[]; department: "men" | "women" | "unisex" }) => {
      return await bulkDeptFn({ data: { productIds, department } });
    },
    onSuccess: (res: any) => {
      if (res?.failedCount && res.failedCount > 0) {
        toast.warning(
          `Moved ${res.count} product(s) to ${bulkTargetDept.toUpperCase()} (${res.failedCount} failed/not found)`,
        );
      } else {
        toast.success(
          `Successfully moved ${res?.count || selectedProductIds.length} product(s) to ${bulkTargetDept.toUpperCase()}`,
        );
      }
      broadcastCatalogUpdate({
        type: "CATALOG_MUTATION",
        mutationType: "BULK_DEPARTMENT_UPDATE",
        timestamp: Date.now(),
      });
      refresh();
      setShowBulkConfirm(false);
      setSelectedProductIds([]);
    },
    onError: (e: Error) => toast.error(e.message || "Failed to transfer products"),
  });

  const products = useMemo(
    () => (Array.isArray(productsQ.data) ? productsQ.data : []),
    [productsQ.data],
  );

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean) as string[])).sort(),
    [products],
  );

  const availableColors = useMemo(() => {
    const colorSet = new Set<string>();
    products.forEach((p) => {
      (p.colors || []).forEach((c) => {
        if (c && typeof c === "string" && c.trim()) {
          colorSet.add(c.trim());
        }
      });
      (p.colorVariants || []).forEach((cv) => {
        if (cv?.name && cv.name.trim()) {
          colorSet.add(cv.name.trim());
        }
      });
    });
    return Array.from(colorSet).sort((a, b) => a.localeCompare(b));
  }, [products]);

  // Filter products
  const visible = useMemo(
    () =>
      products.filter((p) => {
        if (departmentFilter !== "ALL" && (p.department || "men") !== departmentFilter) return false;
        if (search) {
          const q = search.toLowerCase();
          const matchTitle = p.title.toLowerCase().includes(q);
          const matchId = p.id.toLowerCase().includes(q);
          const matchCat = (p.category || "").toLowerCase().includes(q);
          if (!matchTitle && !matchId && !matchCat) return false;
        }
        if (statusFilter !== "ALL" && p.status !== statusFilter) return false;
        if (stockFilter === "IN_STOCK" && p.totalInventory <= 0) return false;
        if (stockFilter === "OUT_OF_STOCK" && p.totalInventory > 0) return false;
        if (categoryFilter !== "ALL" && (p.category ?? "") !== categoryFilter) return false;

        // Production Type Filter
        if (productionTypeFilter !== "ALL") {
          const pType = (p.productionType || (p as any).production_type || "dtf").toLowerCase().trim();
          if (pType !== productionTypeFilter) return false;
        }

        // Color Filter (matches p.colors or p.colorVariants)
        if (colorFilter !== "ALL") {
          const targetColor = colorFilter.toLowerCase().trim();
          const hasColor =
            (p.colors || []).some((c) => c && c.toLowerCase().trim() === targetColor) ||
            (p.colorVariants || []).some((cv) => cv?.name && cv.name.toLowerCase().trim() === targetColor);
          if (!hasColor) return false;
        }

        return true;
      }),
    [products, departmentFilter, search, statusFilter, stockFilter, categoryFilter, productionTypeFilter, colorFilter],
  );

  // Reset to page 1 when filters change
  useEffect(() => {
    setPage(1);
  }, [departmentFilter, search, statusFilter, stockFilter, categoryFilter, productionTypeFilter, colorFilter, pageSize]);

  // Paginated slice
  const totalPages = Math.max(1, Math.ceil(visible.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginatedProducts = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return visible.slice(start, start + pageSize);
  }, [visible, currentPage, pageSize]);

  const handleSelectAllVisible = () => {
    if (selectedProductIds.length === visible.length) {
      setSelectedProductIds([]);
    } else {
      setSelectedProductIds(visible.map((p) => p.id));
    }
  };

  const handleSelectPage = () => {
    const pageIds = paginatedProducts.map((p) => p.id);
    const allSelected = pageIds.every((id) => selectedProductIds.includes(id));
    if (allSelected) {
      setSelectedProductIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedProductIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedProductIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Product Catalog Management</h1>
          <p className="text-sm text-muted-foreground">
            {products.length} product(s) · {products.filter((p) => p.status === "ACTIVE").length} live · {products.filter((p) => (p.department || "men") === "men").length} Men · {products.filter((p) => p.department === "women").length} Women · {products.filter((p) => p.department === "unisex").length} Unisex
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/bundles"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-semibold hover:bg-muted transition-colors"
          >
            <Layers className="h-3.5 w-3.5 text-brand-red" />
            Pairs &amp; Bundles
          </Link>
          {!creating && !editing && (
            <Button className="gap-2 bg-brand-red text-white hover:bg-brand-red/90 cursor-pointer" onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" /> New product
            </Button>
          )}
          <AdminEraseDataButton
            section="products"
            sectionLabel="Products & Catalog"
            onSuccess={() => refresh()}
          />
        </div>
      </div>

      {/* Product Creation Form */}
      {creating && (
        <ProductForm
          heading="New Product"
          submitLabel="Create Product"
          onCancel={() => setCreating(false)}
          onSubmit={async (values) => {
            const res = await createFn({ data: { ...values, stock: Number(values.stock) || 0 } });
            toast.success("Product created successfully");
            broadcastCatalogUpdate({
              type: "PRODUCT_CREATED",
              productId: res?.productId || "",
              timestamp: Date.now(),
            });
            refresh();
            setCreating(false);
          }}
        />
      )}

      {/* Product Edit Form */}
      {editing && (
        <ProductForm
          heading={`Edit · ${editing.title}`}
          submitLabel="Save Changes"
          initial={{
            title: editing.title,
            description: editing.description ?? "",
            detailsHtml: editing.detailsHtml ?? "",
            highlights: (editing.highlights ?? []).map((h) => ({
              id: h.id,
              imageUrl: h.imageUrl,
              title: h.title ?? "",
              description: h.description ?? "",
              displayOrder: h.displayOrder,
              isActive: h.isActive !== false,
            })),
            specifications: (editing.specifications ?? []).map((s) => ({
              id: s.label,
              label: s.label,
              value: s.value,
              displayOrder: s.displayOrder,
              isActive: s.isActive !== false,
            })),
            price: editing.price,
            mrp: editing.mrp != null ? String(editing.mrp) : "",
            isTaxInclusive: editing.isTaxInclusive !== false,
            offers: editing.offers ?? [],
            features: editing.features ?? [],
            careInstructions: editing.careInstructions ?? [],
            manufacturingInfo: editing.manufacturingInfo,
            sizeMeasurements: editing.sizeMeasurements ?? [],
            category: editing.category ?? "",
            subcategory: editing.subcategory ?? "",
            collection: editing.collection ?? "",
            fit: editing.fit ?? "",
            department: editing.department || "men",
            productionType: editing.productionType || (editing as any).production_type || "dtf",
            isFeatured: Boolean(editing.isFeatured),
            isBestSeller: Boolean(editing.isBestSeller),
            isLimitedEdition: Boolean(editing.isLimitedEdition),
            images: editing.images,
            colors: editing.colors,
            colorVariants: editing.colorVariants ?? [],
            sizes: editing.sizes,
            tags: editing.tags.filter((t) => t !== ARCHIVED_TAG),
            stock: String(editing.totalInventory),
            sizeStock: editing.sizeStock,
            isActive: editing.status === "ACTIVE",
            sku: editing.sku ?? "",
            slug: editing.slug ?? "",
            frontShowcaseImage: editing.frontShowcaseImage ?? "",
            backShowcaseImage: editing.backShowcaseImage ?? "",
            frontShowcaseTitle: editing.frontShowcaseTitle ?? "FRONT",
            frontShowcaseSubtitle: editing.frontShowcaseSubtitle ?? "Minimal & Clean",
            backShowcaseTitle: editing.backShowcaseTitle ?? "BACK",
            backShowcaseSubtitle: editing.backShowcaseSubtitle ?? "Bold Statement",
          }}
          onCancel={() => setEditing(null)}
          onSubmit={async (values) => {
            await updateFn({
              data: {
                ...values,
                stock: Number(values.stock) || 0,
                productId: editing.id,
              },
            });
            toast.success("Product updated successfully");
            broadcastCatalogUpdate({
              type: "PRODUCT_UPDATED",
              productId: editing.id,
              timestamp: Date.now(),
            });
            refresh();
            setEditing(null);
          }}
        />
      )}

      {/* Filter and Search Navigation Bar */}
      <div className="space-y-3 rounded-2xl border bg-card p-4">
        {/* Department Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-b pb-3">
          <Button
            size="sm"
            variant={departmentFilter === "ALL" ? "default" : "outline"}
            onClick={() => setDepartmentFilter("ALL")}
            className="text-xs cursor-pointer"
          >
            All Products ({products.length})
          </Button>
          <Button
            size="sm"
            variant={departmentFilter === "men" ? "default" : "outline"}
            onClick={() => setDepartmentFilter("men")}
            className="text-xs cursor-pointer"
          >
            Men's Collection ({products.filter((p) => (p.department || "men") === "men").length})
          </Button>
          <Button
            size="sm"
            variant={departmentFilter === "women" ? "default" : "outline"}
            onClick={() => setDepartmentFilter("women")}
            className="text-xs cursor-pointer"
          >
            Women's Collection ({products.filter((p) => p.department === "women").length})
          </Button>
          <Button
            size="sm"
            variant={departmentFilter === "unisex" ? "default" : "outline"}
            onClick={() => setDepartmentFilter("unisex")}
            className="text-xs cursor-pointer"
          >
            Unisex ({products.filter((p) => p.department === "unisex").length})
          </Button>
        </div>

        {/* Filters and Search row */}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            placeholder="Search by name, ID, category…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full sm:w-64 text-xs"
          />

          <select
            className="h-9 rounded-md border bg-background px-2.5 text-xs shadow-xs"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          >
            <option value="ALL">All Publication Statuses</option>
            <option value="ACTIVE">Published (Active)</option>
            <option value="DRAFT">Draft</option>
          </select>

          <select
            className="h-9 rounded-md border bg-background px-2.5 text-xs shadow-xs"
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value as typeof stockFilter)}
          >
            <option value="ALL">All Stock Statuses</option>
            <option value="IN_STOCK">In Stock (&gt; 0)</option>
            <option value="OUT_OF_STOCK">Out of Stock (= 0)</option>
          </select>

          <select
            className="h-9 rounded-md border bg-background px-2.5 text-xs shadow-xs"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="ALL">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            className="h-9 rounded-md border bg-background px-2.5 text-xs shadow-xs"
            value={productionTypeFilter}
            onChange={(e) => setProductionTypeFilter(e.target.value as typeof productionTypeFilter)}
          >
            <option value="ALL">All Production Types</option>
            <option value="dtf">DTF Printing</option>
            <option value="embroidery">Embroidery</option>
          </select>

          <select
            className="h-9 rounded-md border bg-background px-2.5 text-xs shadow-xs"
            value={colorFilter}
            onChange={(e) => setColorFilter(e.target.value)}
          >
            <option value="ALL">All Colors ({availableColors.length})</option>
            {availableColors.map((col) => (
              <option key={col} value={col}>
                {col}
              </option>
            ))}
          </select>

          {(search ||
            statusFilter !== "ALL" ||
            stockFilter !== "ALL" ||
            categoryFilter !== "ALL" ||
            departmentFilter !== "ALL" ||
            productionTypeFilter !== "ALL" ||
            colorFilter !== "ALL") && (
            <Button
              size="sm"
              variant="ghost"
              className="text-xs h-9 cursor-pointer"
              onClick={() => {
                setSearch("");
                setDepartmentFilter("ALL");
                setStatusFilter("ALL");
                setStockFilter("ALL");
                setCategoryFilter("ALL");
                setProductionTypeFilter("ALL");
                setColorFilter("ALL");
              }}
            >
              Reset Filters
            </Button>
          )}
        </div>
      </div>

      {/* Bulk Action Sticky Bar (Appears when items are selected) */}
      {selectedProductIds.length > 0 && (
        <div className="sticky top-16 z-30 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-red/30 bg-card p-3 shadow-lg animate-in slide-in-from-top-2 duration-150">
          <div className="flex items-center gap-2">
            <Badge variant="default" className="bg-brand-red text-white text-xs font-bold">
              {selectedProductIds.length} Selected
            </Badge>
            <span className="text-xs text-muted-foreground">
              Bulk Department Transfer
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold">Move to:</span>
            <select
              value={bulkTargetDept}
              onChange={(e) => setBulkTargetDept(e.target.value as any)}
              className="h-8 rounded-md border bg-background px-2 text-xs font-medium"
            >
              <option value="women">Women</option>
              <option value="men">Men</option>
              <option value="unisex">Unisex</option>
            </select>

            <Button
              size="sm"
              className="h-8 gap-1.5 text-xs bg-brand-red text-white hover:bg-brand-red/90 cursor-pointer"
              onClick={() => setShowBulkConfirm(true)}
            >
              <ArrowRightLeft className="h-3.5 w-3.5" /> Transfer {selectedProductIds.length} Product(s)
            </Button>

            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs cursor-pointer"
              onClick={() => setSelectedProductIds([])}
            >
              Deselect All
            </Button>
          </div>
        </div>
      )}

      {/* Product Table Header with Select All & Select Page */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-2 text-xs font-semibold text-muted-foreground">
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={handleSelectPage}
            className="flex items-center gap-1.5 hover:text-foreground transition cursor-pointer"
          >
            {paginatedProducts.length > 0 && paginatedProducts.every((p) => selectedProductIds.includes(p.id)) ? (
              <CheckSquare className="h-4 w-4 text-brand-red" />
            ) : (
              <Square className="h-4 w-4 text-muted-foreground" />
            )}
            <span>Select Page ({paginatedProducts.length})</span>
          </button>

          {visible.length > paginatedProducts.length && (
            <button
              type="button"
              onClick={handleSelectAllVisible}
              className="hover:text-foreground transition underline-offset-2 hover:underline cursor-pointer"
            >
              Select All Visible ({visible.length})
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span>
            Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, visible.length)} of {visible.length}
          </span>
          <select
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            className="h-7 rounded border bg-background px-1.5 text-[11px]"
          >
            <option value={10}>10 / page</option>
            <option value={20}>20 / page</option>
            <option value={50}>50 / page</option>
            <option value={100}>100 / page</option>
          </select>
        </div>
      </div>

      {/* Product List Table / Rows */}
      {productsQ.isLoading ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="flex flex-col gap-4 rounded-xl border bg-card p-4 lg:flex-row lg:items-center justify-between"
            >
              <div className="flex min-w-0 flex-1 items-center gap-4">
                <Skeleton className="h-16 w-16 shrink-0 rounded-md" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-5 w-48 rounded" />
                  <Skeleton className="h-3.5 w-36 rounded" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : productsQ.isError ? (
        <p className="text-destructive">
          {(productsQ.error as Error)?.message ?? "Could not load products"}
        </p>
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-12 text-center text-muted-foreground">
          <p className="font-semibold text-foreground">No products match your filters.</p>
          <p className="text-xs mt-1">Try resetting the department or status filters above.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {paginatedProducts.map((p) => {
            const isSelected = selectedProductIds.includes(p.id);
            const dept = (p.department || "men").toLowerCase();
            const isOutOfStock = p.totalInventory <= 0;

            return (
              <div
                key={p.id}
                className={`flex flex-col gap-4 rounded-xl border bg-card p-3.5 transition lg:flex-row lg:items-center ${
                  isSelected ? "border-brand-red/50 bg-brand-red/[0.02]" : "hover:border-foreground/30"
                }`}
              >
                {/* Row Checkbox & Media */}
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => handleToggleSelect(p.id)}
                    className="p-1 text-muted-foreground hover:text-foreground transition cursor-pointer"
                  >
                    {isSelected ? (
                      <CheckSquare className="h-4 w-4 text-brand-red" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </button>

                  {p.featuredImage ? (
                    <img
                      src={p.featuredImage}
                      alt={p.title}
                      loading="lazy"
                      className="h-16 w-16 shrink-0 rounded-lg bg-muted object-cover border"
                    />
                  ) : (
                    <div className="h-16 w-16 shrink-0 rounded-lg bg-muted border flex items-center justify-center text-xs text-muted-foreground">
                      No img
                    </div>
                  )}

                  {/* Product Details */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-bold text-sm">{p.title}</span>
                      <span className="font-mono text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                        #{p.id}
                      </span>
                      {p.isFeatured && (
                        <Badge variant="outline" className="text-[10px] bg-amber-500/10 text-amber-500 border-amber-500/30">
                          Featured
                        </Badge>
                      )}
                      {p.isBestSeller && (
                        <Badge variant="outline" className="text-[10px] bg-brand-red/10 text-brand-red border-brand-red/30 font-bold">
                          Best Seller
                        </Badge>
                      )}
                      {p.isLimitedEdition && (
                        <Badge variant="outline" className="text-[10px] bg-zinc-900 text-white border-zinc-900 font-bold uppercase tracking-wider">
                          Limited Edition
                        </Badge>
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {/* Department Badge */}
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-bold uppercase tracking-wider ${
                          dept === "women"
                            ? "bg-rose-500/15 text-rose-500 border-rose-500/30"
                            : dept === "men"
                            ? "bg-blue-500/15 text-blue-500 border-blue-500/30"
                            : "bg-purple-500/15 text-purple-500 border-purple-500/30"
                        }`}
                      >
                        {dept}
                      </Badge>

                      {/* Production Type Badge */}
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-semibold uppercase tracking-wider ${
                          (p.productionType || (p as any).production_type || "dtf") === "embroidery"
                            ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                            : "bg-neutral-500/10 text-neutral-600 dark:text-neutral-400 border-neutral-500/20"
                        }`}
                      >
                        {(p.productionType || (p as any).production_type || "dtf") === "embroidery"
                          ? "Embroidery"
                          : "DTF"}
                      </Badge>

                      {p.category && (
                        <span className="font-medium text-foreground">
                          {p.category} {p.subcategory ? `› ${p.subcategory}` : ""}
                        </span>
                      )}

                      {p.fit && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-brand-red/40 text-brand-red">
                          {p.fit}
                        </Badge>
                      )}

                      <span>·</span>

                      {/* Pricing */}
                      <span className="font-bold text-foreground">{money(p.price)}</span>
                      {p.mrp && Number(p.mrp) > Number(p.price) && (
                        <>
                          <span className="line-through text-muted-foreground/70 text-[11px]">
                            {money(p.mrp)}
                          </span>
                          <span className="rounded bg-emerald-500/15 px-1 py-0.2 text-[10px] font-bold text-emerald-500">
                            {Math.round(((Number(p.mrp) - Number(p.price)) / Number(p.mrp)) * 100)}% OFF
                          </span>
                        </>
                      )}

                      <span>·</span>

                      {/* Stock Status */}
                      <span
                        className={`font-semibold ${
                          isOutOfStock ? "text-destructive font-bold" : "text-emerald-500"
                        }`}
                      >
                        {isOutOfStock ? "Out of stock" : `Stock: ${p.totalInventory}`}
                      </span>
                    </div>

                    {/* Sizes and Colors Badges */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      {p.sizes.map((s) => (
                        <Badge key={`s-${s}`} variant="outline" className="text-[10px] px-1.5 py-0">
                          {s}
                        </Badge>
                      ))}
                      {p.colors.map((c) => (
                        <Badge key={`c-${c}`} variant="secondary" className="text-[10px] px-1.5 py-0">
                          {c}
                        </Badge>
                      ))}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Link
                        to="/admin/inventory"
                        className="inline-block text-xs font-medium text-primary hover:underline"
                      >
                        Manage size / colour stock →
                      </Link>
                      <a
                        href={`/product/${p.slug || p.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" /> View on store
                      </a>
                    </div>
                  </div>
                </div>

                {/* Status and Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Badge variant={p.status === "ACTIVE" ? "default" : "secondary"} className="text-xs font-semibold">
                    {p.tags.includes(ARCHIVED_TAG) ? "ARCHIVED" : p.status}
                  </Badge>

                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1 text-xs cursor-pointer"
                    onClick={() => {
                      setCreating(false);
                      setEditing(p);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    <Pencil className="h-3 w-3" /> Edit
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs cursor-pointer"
                    onClick={() =>
                      toggleStatus.mutate({
                        productId: p.id,
                        status: p.status === "ACTIVE" ? "DRAFT" : "ACTIVE",
                      })
                    }
                  >
                    {p.status === "ACTIVE" ? "Unpublish" : "Publish"}
                  </Button>

                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 w-8 p-0 text-destructive hover:bg-destructive/10 cursor-pointer"
                    onClick={() => setDeletingProduct(p)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex flex-col sm:flex-row items-center justify-between border-t pt-4 gap-3">
          <div className="text-xs text-muted-foreground">
            Page {currentPage} of {totalPages} ({visible.length} total products)
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-8 px-2.5 text-xs gap-1 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Previous
            </Button>
            <div className="flex items-center gap-1">
              {Array.from({ length: Math.min(5, totalPages) }).map((_, i) => {
                let pNum = i + 1;
                if (totalPages > 5 && currentPage > 3) {
                  pNum = currentPage - 2 + i;
                  if (pNum > totalPages) pNum = totalPages - (4 - i);
                }
                const isCur = pNum === currentPage;
                return (
                  <button
                    key={pNum}
                    type="button"
                    onClick={() => setPage(pNum)}
                    className={`h-7 w-7 rounded-md text-xs font-semibold transition cursor-pointer ${
                      isCur
                        ? "bg-brand-red text-white"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {pNum}
                  </button>
                );
              })}
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 px-2.5 text-xs gap-1 cursor-pointer"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}

      {/* Bulk Transfer Confirmation Dialog */}
      {showBulkConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-red/10 text-brand-red">
                <ArrowRightLeft className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold">Confirm Bulk Transfer</h3>
                <p className="text-xs text-muted-foreground">Batch move products between departments</p>
              </div>
            </div>

            <p className="text-sm text-foreground">
              Are you sure you want to transfer{" "}
              <span className="font-bold text-brand-red">{selectedProductIds.length} product(s)</span> to the{" "}
              <span className="font-bold uppercase text-foreground">{bulkTargetDept}</span> department?
            </p>

            <div className="rounded-lg bg-secondary/60 p-3 text-xs text-muted-foreground space-y-1">
              <p className="flex items-center gap-1.5 font-medium text-foreground">
                <Check className="h-3.5 w-3.5 text-emerald-500" /> Preserves existing product IDs &amp; URLs
              </p>
              <p className="flex items-center gap-1.5 font-medium text-foreground">
                <Check className="h-3.5 w-3.5 text-emerald-500" /> Preserves inventory, sizes &amp; past orders
              </p>
              <p className="flex items-center gap-1.5 font-medium text-foreground">
                <Check className="h-3.5 w-3.5 text-emerald-500" /> Instantly updates storefront collections
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowBulkConfirm(false)}
                disabled={bulkTransferMut.isPending}
                className="cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                className="bg-brand-red text-white hover:bg-brand-red/90 cursor-pointer"
                disabled={bulkTransferMut.isPending}
                onClick={() =>
                  bulkTransferMut.mutate({
                    productIds: selectedProductIds,
                    department: bulkTargetDept,
                  })
                }
              >
                {bulkTransferMut.isPending ? "Transferring..." : "Confirm & Transfer"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-xl space-y-4 animate-in zoom-in-95 duration-150">
            <h3 className="text-lg font-bold">Delete Product</h3>
            <p className="text-sm text-muted-foreground">
              Are you sure you want to delete{" "}
              <span className="font-semibold text-foreground">"{deletingProduct.title}"</span>? This
              will permanently remove the product and its variants, images, and reviews from the
              database. This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDeletingProduct(null)}
                disabled={del.isPending}
                className="cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                size="sm"
                disabled={del.isPending}
                className="cursor-pointer"
                onClick={() => {
                  del.mutate(deletingProduct.id, {
                    onSuccess: () => {
                      setDeletingProduct(null);
                    },
                  });
                }}
              >
                {del.isPending ? "Deleting..." : "Delete Permanently"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

