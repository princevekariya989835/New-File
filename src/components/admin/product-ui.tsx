import { useRef, useState } from "react";
import { toast } from "sonner";
import { uploadProductImage } from "@/lib/product-images";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  X,
  Upload,
  Star,
  Image as ImageIcon,
  Plus,
  Trash2,
  Loader2,
  Link as LinkIcon,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Edit2,
} from "lucide-react";
import {
  KeyHighlightsEditor,
  ProductSpecificationsEditor,
  ProductDescriptionEditor,
  ProductOffersEditor,
  ProductMeasurementsEditor,
  ProductFeaturesEditor,
  ProductCareEditor,
  ProductManufacturingEditor,
  type ProductHighlightItem,
  type ProductSpecificationItem,
} from "./product-details-editor";
import type { ProductOfferInput } from "@/lib/admin-utils";
import {
  OVERSIZED_TEE_SIZE_CHART,
  getSleeveMeasurement,
  isOversizedTeeProduct,
  type GarmentMeasurement,
  type ManufacturingInfo,
  type ProductColorVariant,
} from "@/lib/fallback-products";

export {
  KeyHighlightsEditor,
  ProductSpecificationsEditor,
  ProductDescriptionEditor,
  ProductOffersEditor,
  ProductMeasurementsEditor,
  ProductFeaturesEditor,
  ProductCareEditor,
  ProductManufacturingEditor,
};
export type { ProductHighlightItem, ProductSpecificationItem, ProductColorVariant };

export const ARCHIVED_TAG = "__archived";

export type ProductFormValues = {
  title: string;
  description: string;
  detailsHtml?: string;
  price: string;
  mrp?: string;
  isTaxInclusive?: boolean;
  category: string;
  subcategory?: string;
  collection?: string;
  fit?: string | null;
  department: "men" | "women" | "unisex";
  productionType?: "dtf" | "embroidery";
  isFeatured?: boolean;
  isBestSeller?: boolean;
  isLimitedEdition?: boolean;
  images: string[];
  colors: string[];
  colorVariants?: ProductColorVariant[];
  sizes: string[];
  sizeStock?: Record<string, number>;
  tags: string[];
  stock: string;
  isActive: boolean;
  highlights?: ProductHighlightItem[];
  specifications?: ProductSpecificationItem[];
  offers?: ProductOfferInput[];
  features?: string[];
  careInstructions?: string[];
  manufacturingInfo?: ManufacturingInfo;
  sizeMeasurements?: GarmentMeasurement[];
  sku?: string;
  slug?: string;
  frontShowcaseImage?: string;
  backShowcaseImage?: string;
  frontShowcaseTitle?: string;
  frontShowcaseSubtitle?: string;
  backShowcaseTitle?: string;
  backShowcaseSubtitle?: string;
};

export function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-bold">{value}</div>
    </div>
  );
}

export function StockEditor({
  productId,
  stock,
  onSave,
  saving,
}: {
  productId: string;
  stock: number;
  onSave: (productId: string, quantity: number) => void;
  saving: boolean;
}) {
  const [val, setVal] = useState(String(stock));
  const dirty = val !== String(stock);
  return (
    <div className="mt-2 flex items-center gap-1.5">
      <span className="w-12 shrink-0 text-xs font-medium">Stock</span>
      <Input
        type="number"
        min={0}
        value={val}
        onChange={(e) => setVal(e.target.value)}
        className="h-7 w-24 px-2 text-xs"
      />
      <Button
        type="button"
        size="sm"
        variant={dirty ? "default" : "ghost"}
        disabled={!dirty || saving}
        onClick={() => {
          const q = parseInt(val, 10);
          if (Number.isFinite(q) && q >= 0) onSave(productId, q);
        }}
        className="h-7 px-2 text-xs"
      >
        Save
      </Button>
    </div>
  );
}

export function ChipInput({
  label,
  values,
  onChange,
  placeholder,
  suggestions = [],
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  suggestions?: string[];
}) {
  const [draft, setDraft] = useState("");

  const add = (raw: string) => {
    const parts = raw
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    if (!parts.length) return;
    onChange(Array.from(new Set([...values, ...parts])));
    setDraft("");
  };

  return (
    <div>
      <Label>{label}</Label>
      <div className="mt-1 flex gap-2">
        <Input
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(draft);
            }
          }}
        />
        <Button type="button" variant="outline" onClick={() => add(draft)}>
          Add
        </Button>
      </div>
      {suggestions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {suggestions
            .filter((s) => !values.includes(s))
            .map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => add(s)}
                className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground hover:bg-secondary"
              >
                + {s}
              </button>
            ))}
        </div>
      )}
      {values.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {values.map((v) => (
            <span
              key={v}
              className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs"
            >
              {v}
              <button
                type="button"
                aria-label={`Remove ${v}`}
                onClick={() => onChange(values.filter((x) => x !== v))}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function ImageManager({
  images,
  onChange,
}: {
  images: string[];
  onChange: (next: string[]) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [showUrlInput, setShowUrlInput] = useState(false);

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    const uploaded: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const result = await uploadProductImage(file);
        if (result) uploaded.push(result);
      } catch (e) {
        toast.error((e as Error).message);
      }
    }
    setUploading(false);
    if (uploaded.length) {
      onChange([...images, ...uploaded]);
      toast.success(`${uploaded.length} image(s) ready`);
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const handleAddUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    if (
      !trimmed.startsWith("http://") &&
      !trimmed.startsWith("https://") &&
      !trimmed.startsWith("/")
    ) {
      toast.error("Please enter a valid image URL (e.g. https://... or /...)");
      return;
    }
    onChange([...images, trimmed]);
    setUrlInput("");
    setShowUrlInput(false);
    toast.success("Image URL added");
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-medium">Product Photos ({images.length})</Label>
        <button
          type="button"
          onClick={() => setShowUrlInput((v) => !v)}
          className="text-xs text-primary hover:underline flex items-center gap-1"
        >
          <LinkIcon className="h-3 w-3" />
          {showUrlInput ? "Hide URL input" : "Add via image URL"}
        </button>
      </div>

      {showUrlInput && (
        <div className="flex gap-2">
          <Input
            placeholder="Paste image link (https://...)"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddUrl();
              }
            }}
            className="h-9 text-sm"
          />
          <Button type="button" size="sm" onClick={handleAddUrl} className="shrink-0 gap-1">
            <Plus className="h-4 w-4" /> Add
          </Button>
        </div>
      )}

      {/* Drag & Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => !uploading && fileRef.current?.click()}
        className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer ${
          dragOver
            ? "border-primary bg-primary/5"
            : "border-muted-foreground/25 hover:border-primary/50 hover:bg-muted/30"
        }`}
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif"
          multiple
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-secondary text-primary">
          {uploading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Upload className="h-5 w-5" />
          )}
        </div>
        <div>
          <p className="text-sm font-medium">
            {uploading ? "Processing photo(s)…" : "Click to upload or drag and drop"}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            PNG, JPG, WebP or AVIF (auto-resized and optimized)
          </p>
        </div>
      </div>

      {/* Image Previews */}
      {images.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3 pt-1">
          {images.map((url, i) => (
            <div
              key={`${url.slice(0, 30)}-${i}`}
              className="group relative aspect-square rounded-xl border bg-secondary/50 overflow-hidden shadow-xs"
            >
              <img
                src={url}
                alt={`Product photo ${i + 1}`}
                className="h-full w-full object-cover"
                onError={(e) => {
                  const img = e.currentTarget;
                  if (img.dataset["retried"]) return;
                  img.dataset["retried"] = "1";
                  setTimeout(() => {
                    img.src = `${url}${url.includes("?") ? "&" : "?"}r=${Date.now()}`;
                  }, 800);
                }}
              />

              {i === 0 ? (
                <span className="absolute left-1.5 top-1.5 rounded-full bg-brand-red px-2 py-0.5 text-[10px] font-semibold text-white shadow-xs">
                  Cover
                </span>
              ) : (
                <button
                  type="button"
                  title="Make cover photo"
                  className="absolute left-1.5 top-1.5 rounded-full bg-background/90 p-1.5 opacity-90 transition-opacity hover:opacity-100 hover:scale-110 shadow-xs"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange([url, ...images.filter((_, idx) => idx !== i)]);
                  }}
                >
                  <Star className="h-3 w-3 text-muted-foreground hover:text-amber-500" />
                </button>
              )}

              <button
                type="button"
                title="Remove photo"
                className="absolute right-1.5 top-1.5 rounded-full bg-background/90 p-1.5 text-destructive opacity-90 transition-opacity hover:opacity-100 hover:scale-110 shadow-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(images.filter((_, idx) => idx !== i));
                }}
              >
                <X className="h-3.5 w-3.5" />
              </button>

              {/* Image Reorder Controls */}
              <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity bg-background/80 backdrop-blur-xs rounded-md px-1 py-0.5 shadow-xs">
                <button
                  type="button"
                  disabled={i === 0}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (i === 0) return;
                    const next = [...images];
                    const temp = next[i - 1];
                    next[i - 1] = next[i];
                    next[i] = temp;
                    onChange(next);
                  }}
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-20"
                  title="Move earlier"
                >
                  <ChevronLeft className="h-3 w-3" />
                </button>
                <span className="text-[9px] font-semibold text-muted-foreground">
                  {i + 1}/{images.length}
                </span>
                <button
                  type="button"
                  disabled={i === images.length - 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (i === images.length - 1) return;
                    const next = [...images];
                    const temp = next[i + 1];
                    next[i + 1] = next[i];
                    next[i] = temp;
                    onChange(next);
                  }}
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-20"
                  title="Move later"
                >
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Dedicated Product Showcase Images Editor (FRONT & BACK)
 * Independent of the main product gallery order.
 */
export function ProductShowcaseImagesEditor({
  frontImage = "",
  backImage = "",
  frontTitle = "FRONT",
  frontSubtitle = "Minimal & Clean",
  backTitle = "BACK",
  backSubtitle = "Bold Statement",
  availableImages = [],
  onChangeFrontImage,
  onChangeBackImage,
  onChangeFrontTitle,
  onChangeFrontSubtitle,
  onChangeBackTitle,
  onChangeBackSubtitle,
}: {
  frontImage?: string;
  backImage?: string;
  frontTitle?: string;
  frontSubtitle?: string;
  backTitle?: string;
  backSubtitle?: string;
  availableImages?: string[];
  onChangeFrontImage: (url: string) => void;
  onChangeBackImage: (url: string) => void;
  onChangeFrontTitle: (title: string) => void;
  onChangeFrontSubtitle: (sub: string) => void;
  onChangeBackTitle: (title: string) => void;
  onChangeBackSubtitle: (sub: string) => void;
}) {
  const frontFileRef = useRef<HTMLInputElement>(null);
  const backFileRef = useRef<HTMLInputElement>(null);
  const [uploadingFront, setUploadingFront] = useState(false);
  const [uploadingBack, setUploadingBack] = useState(false);
  const [showGalleryPickerFront, setShowGalleryPickerFront] = useState(false);
  const [showGalleryPickerBack, setShowGalleryPickerBack] = useState(false);
  const [manualUrlFront, setManualUrlFront] = useState("");
  const [manualUrlBack, setManualUrlBack] = useState("");

  const handleUploadFront = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFront(true);
    try {
      const url = await uploadProductImage(file);
      if (url) {
        onChangeFrontImage(url);
        toast.success("Front showcase image uploaded successfully");
      }
    } catch (err) {
      toast.error((err as Error).message || "Upload failed");
    } finally {
      setUploadingFront(false);
      if (frontFileRef.current) frontFileRef.current.value = "";
    }
  };

  const handleUploadBack = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBack(true);
    try {
      const url = await uploadProductImage(file);
      if (url) {
        onChangeBackImage(url);
        toast.success("Back showcase image uploaded successfully");
      }
    } catch (err) {
      toast.error((err as Error).message || "Upload failed");
    } finally {
      setUploadingBack(false);
      if (backFileRef.current) backFileRef.current.value = "";
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-border/80 bg-card/60 p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
        <div>
          <h4 className="text-sm font-bold tracking-tight text-foreground flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-red text-[10px] font-bold text-white">
              ★
            </span>
            Product Showcase Images (FRONT &amp; BACK)
          </h4>
          <p className="text-xs text-muted-foreground mt-0.5">
            Explicitly assign which images appear in the split FRONT and BACK showcase section below the main gallery.
            These assignments are persistent and independent of the gallery order.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
        {/* PANEL A: FRONT SHOWCASE IMAGE */}
        <div className="space-y-3.5 rounded-xl border border-border/70 bg-secondary/20 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-brand-red" />
              1. Front Showcase Image (Left Panel)
            </span>
            {frontImage && (
              <span className="text-[10px] font-semibold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
                Active
              </span>
            )}
          </div>

          {/* Visual Preview */}
          <div className="relative aspect-[16/10] overflow-hidden rounded-xl border border-border/80 bg-neutral-100 dark:bg-neutral-900 shadow-xs flex items-center justify-center">
            {frontImage ? (
              <>
                <img
                  src={frontImage}
                  alt="Front Showcase Preview"
                  className="h-full w-full object-cover object-center"
                  onError={(e) => {
                    e.currentTarget.src = "/placeholder-tee.jpg";
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent flex flex-col justify-end p-3.5 pointer-events-none">
                  <span className="text-xs font-black tracking-widest uppercase text-white">
                    {frontTitle || "FRONT"}
                  </span>
                  <span className="text-[11px] text-white/80 font-medium">
                    {frontSubtitle || "Minimal & Clean"}
                  </span>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center p-4 text-center text-muted-foreground">
                <ImageIcon className="h-8 w-8 stroke-1 text-muted-foreground/60 mb-2" />
                <p className="text-xs font-semibold text-foreground">No Front Image Selected</p>
                <p className="text-[11px] text-muted-foreground max-w-[220px] mt-0.5">
                  Upload a photo or select from existing gallery images below.
                </p>
              </div>
            )}
          </div>

          {/* Controls: Upload, Select from Gallery, URL */}
          <div className="space-y-2">
            <input
              type="file"
              ref={frontFileRef}
              accept="image/*"
              className="hidden"
              onChange={handleUploadFront}
            />

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={uploadingFront}
                onClick={() => frontFileRef.current?.click()}
                className="text-xs h-8 gap-1.5"
              >
                {uploadingFront ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>{frontImage ? "Replace Photo" : "Upload Front Photo"}</span>
              </Button>

              {availableImages.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowGalleryPickerFront(!showGalleryPickerFront)}
                  className="text-xs h-8 gap-1.5"
                >
                  <Sparkles className="h-3.5 w-3.5 text-brand-red" />
                  <span>Choose from Gallery ({availableImages.length})</span>
                </Button>
              )}

              {frontImage && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onChangeFrontImage("")}
                  className="text-xs h-8 text-destructive hover:bg-destructive/10 gap-1 ml-auto"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </Button>
              )}
            </div>

            {/* Quick Gallery Picker Drawer */}
            {showGalleryPickerFront && availableImages.length > 0 && (
              <div className="p-2.5 rounded-lg border border-border/80 bg-background/80 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                  <span>Click any image to set as Front Showcase:</span>
                  <button
                    type="button"
                    onClick={() => setShowGalleryPickerFront(false)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Close
                  </button>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                  {availableImages.map((imgUrl, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        onChangeFrontImage(imgUrl);
                        setShowGalleryPickerFront(false);
                        toast.success("Front showcase image updated from gallery");
                      }}
                      className={`relative aspect-square overflow-hidden rounded-lg border-2 transition-all cursor-pointer ${
                        frontImage === imgUrl
                          ? "border-brand-red ring-2 ring-brand-red/30 scale-105"
                          : "border-border hover:border-foreground/50 opacity-80 hover:opacity-100"
                      }`}
                    >
                      <img src={imgUrl} alt={`Gallery ${i}`} className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Manual URL Input Option */}
            <div className="flex gap-2 pt-1">
              <Input
                placeholder="Or paste front image URL / media ID…"
                value={manualUrlFront}
                onChange={(e) => setManualUrlFront(e.target.value)}
                className="h-8 text-xs font-mono"
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={!manualUrlFront.trim()}
                onClick={() => {
                  onChangeFrontImage(manualUrlFront.trim());
                  setManualUrlFront("");
                  toast.success("Front image URL applied");
                }}
                className="h-8 px-3 text-xs"
              >
                Set
              </Button>
            </div>
          </div>

          {/* Heading & Subtitle Inputs */}
          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border/50">
            <div>
              <Label className="text-[11px] font-semibold text-muted-foreground">Front Heading</Label>
              <Input
                value={frontTitle}
                onChange={(e) => onChangeFrontTitle(e.target.value)}
                placeholder="FRONT"
                className="mt-1 h-8 text-xs font-bold"
              />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-muted-foreground">Front Subtitle</Label>
              <Input
                value={frontSubtitle}
                onChange={(e) => onChangeFrontSubtitle(e.target.value)}
                placeholder="Minimal & Clean"
                className="mt-1 h-8 text-xs"
              />
            </div>
          </div>
        </div>

        {/* PANEL B: BACK SHOWCASE IMAGE */}
        <div className="space-y-3.5 rounded-xl border border-border/70 bg-secondary/20 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-brand-red" />
              2. Back Showcase Image (Right Panel)
            </span>
            {backImage && (
              <span className="text-[10px] font-semibold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
                Active
              </span>
            )}
          </div>

          {/* Visual Preview */}
          <div className="relative aspect-[16/10] overflow-hidden rounded-xl border border-border/80 bg-neutral-100 dark:bg-neutral-900 shadow-xs flex items-center justify-center">
            {backImage ? (
              <>
                <img
                  src={backImage}
                  alt="Back Showcase Preview"
                  className="h-full w-full object-cover object-center"
                  onError={(e) => {
                    e.currentTarget.src = "/placeholder-tee.jpg";
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent flex flex-col justify-end p-3.5 text-right pointer-events-none">
                  <span className="text-xs font-black tracking-widest uppercase text-white">
                    {backTitle || "BACK"}
                  </span>
                  <span className="text-[11px] text-white/80 font-medium">
                    {backSubtitle || "Bold Statement"}
                  </span>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center p-4 text-center text-muted-foreground">
                <ImageIcon className="h-8 w-8 stroke-1 text-muted-foreground/60 mb-2" />
                <p className="text-xs font-semibold text-foreground">No Back Image Selected</p>
                <p className="text-[11px] text-muted-foreground max-w-[220px] mt-0.5">
                  Upload a photo or select from existing gallery images below.
                </p>
              </div>
            )}
          </div>

          {/* Controls: Upload, Select from Gallery, URL */}
          <div className="space-y-2">
            <input
              type="file"
              ref={backFileRef}
              accept="image/*"
              className="hidden"
              onChange={handleUploadBack}
            />

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={uploadingBack}
                onClick={() => backFileRef.current?.click()}
                className="text-xs h-8 gap-1.5"
              >
                {uploadingBack ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>{backImage ? "Replace Photo" : "Upload Back Photo"}</span>
              </Button>

              {availableImages.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowGalleryPickerBack(!showGalleryPickerBack)}
                  className="text-xs h-8 gap-1.5"
                >
                  <Sparkles className="h-3.5 w-3.5 text-brand-red" />
                  <span>Choose from Gallery ({availableImages.length})</span>
                </Button>
              )}

              {backImage && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onChangeBackImage("")}
                  className="text-xs h-8 text-destructive hover:bg-destructive/10 gap-1 ml-auto"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </Button>
              )}
            </div>

            {/* Quick Gallery Picker Drawer */}
            {showGalleryPickerBack && availableImages.length > 0 && (
              <div className="p-2.5 rounded-lg border border-border/80 bg-background/80 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                  <span>Click any image to set as Back Showcase:</span>
                  <button
                    type="button"
                    onClick={() => setShowGalleryPickerBack(false)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Close
                  </button>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                  {availableImages.map((imgUrl, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        onChangeBackImage(imgUrl);
                        setShowGalleryPickerBack(false);
                        toast.success("Back showcase image updated from gallery");
                      }}
                      className={`relative aspect-square overflow-hidden rounded-lg border-2 transition-all cursor-pointer ${
                        backImage === imgUrl
                          ? "border-brand-red ring-2 ring-brand-red/30 scale-105"
                          : "border-border hover:border-foreground/50 opacity-80 hover:opacity-100"
                      }`}
                    >
                      <img src={imgUrl} alt={`Gallery ${i}`} className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Manual URL Input Option */}
            <div className="flex gap-2 pt-1">
              <Input
                placeholder="Or paste back image URL / media ID…"
                value={manualUrlBack}
                onChange={(e) => setManualUrlBack(e.target.value)}
                className="h-8 text-xs font-mono"
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={!manualUrlBack.trim()}
                onClick={() => {
                  onChangeBackImage(manualUrlBack.trim());
                  setManualUrlBack("");
                  toast.success("Back image URL applied");
                }}
                className="h-8 px-3 text-xs"
              >
                Set
              </Button>
            </div>
          </div>

          {/* Heading & Subtitle Inputs */}
          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border/50">
            <div>
              <Label className="text-[11px] font-semibold text-muted-foreground">Back Heading</Label>
              <Input
                value={backTitle}
                onChange={(e) => onChangeBackTitle(e.target.value)}
                placeholder="BACK"
                className="mt-1 h-8 text-xs font-bold"
              />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-muted-foreground">Back Subtitle</Label>
              <Input
                value={backSubtitle}
                onChange={(e) => onChangeBackSubtitle(e.target.value)}
                placeholder="Bold Statement"
                className="mt-1 h-8 text-xs"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const COLOR_PRESETS = [
  { name: "Black", hex: "#000000" },
  { name: "White", hex: "#FFFFFF" },
  { name: "Red", hex: "#E31B23" },
  { name: "Maroon", hex: "#7B1113" },
  { name: "Navy Blue", hex: "#1B2A4A" },
  { name: "Olive Green", hex: "#556B2F" },
  { name: "Charcoal", hex: "#2D2D2D" },
  { name: "Beige", hex: "#D4C5B9" },
];

function getVariantImages(v: ProductColorVariant): string[] {
  if (Array.isArray(v.images) && v.images.length > 0) return v.images;
  if (v.imageUrl) return [v.imageUrl];
  return [];
}

export function ProductColorVariantsEditor({
  colorVariants = [],
  onChange,
}: {
  colorVariants: ProductColorVariant[];
  onChange: (next: ProductColorVariant[]) => void;
}) {
  const [draftName, setDraftName] = useState("");
  const [draftHex, setDraftHex] = useState("#000000");
  const [draftImages, setDraftImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlDraft, setUrlDraft] = useState("");

  const draftFileInputRef = useRef<HTMLInputElement>(null);
  const directFileInputRef = useRef<HTMLInputElement>(null);
  const [directTargetId, setDirectTargetId] = useState<string | null>(null);

  const replaceFileInputRef = useRef<HTMLInputElement>(null);
  const [replaceTarget, setReplaceTarget] = useState<{ variantId: string; imageIndex: number } | null>(null);

  // Upload multiple files for the draft color variant
  const handleDraftFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    const newUploaded: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const res = await uploadProductImage(file);
        if (res) newUploaded.push(res);
      } catch (e: any) {
        toast.error(e?.message || "Failed to upload photo");
      }
    }
    setUploading(false);
    if (newUploaded.length > 0) {
      setDraftImages((prev) => [...prev, ...newUploaded]);
      toast.success(`${newUploaded.length} photo(s) added to color`);
    }
    if (draftFileInputRef.current) draftFileInputRef.current.value = "";
  };

  const handleAddDraftUrl = () => {
    const trimmed = urlDraft.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://") && !trimmed.startsWith("/")) {
      toast.error("Please enter a valid image URL");
      return;
    }
    setDraftImages((prev) => [...prev, trimmed]);
    setUrlDraft("");
    setShowUrlInput(false);
    toast.success("Image URL added");
  };

  const handleDraftRemoveImage = (index: number) => {
    setDraftImages((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleDraftMakeCover = (index: number) => {
    setDraftImages((prev) => {
      const next = [...prev];
      const [target] = next.splice(index, 1);
      return [target, ...next];
    });
  };

  const handleDraftMove = (fromIndex: number, toIndex: number) => {
    setDraftImages((prev) => {
      if (toIndex < 0 || toIndex >= prev.length) return prev;
      const next = [...prev];
      const [target] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, target);
      return next;
    });
  };

  const handleSave = () => {
    const name = draftName.trim();
    if (!name) {
      toast.error("Please enter a color name (e.g. Black, White, Red, Blue)");
      return;
    }
    const hex = draftHex.trim() || "#000000";
    if (draftImages.length === 0) {
      toast.error("Please upload at least one image for this color");
      return;
    }

    if (editingId) {
      onChange(
        colorVariants.map((v) => {
          if ((v.id || v.name) === editingId) {
            return {
              ...v,
              name,
              hex,
              images: draftImages,
              imageUrl: draftImages[0] || "",
            };
          }
          return v;
        }),
      );
      toast.success(`Updated color "${name}"`);
      setEditingId(null);
    } else {
      const newVariant: ProductColorVariant = {
        id: `cv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        hex,
        images: draftImages,
        imageUrl: draftImages[0] || "",
      };
      onChange([...colorVariants, newVariant]);
      toast.success(`Added color "${name}" with ${draftImages.length} photo(s)`);
    }

    setDraftName("");
    setDraftHex("#000000");
    setDraftImages([]);
    setShowUrlInput(false);
    setUrlDraft("");
  };

  const startEdit = (v: ProductColorVariant) => {
    setEditingId(v.id || v.name);
    setDraftName(v.name);
    setDraftHex(v.hex || "#000000");
    setDraftImages(getVariantImages(v));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraftName("");
    setDraftHex("#000000");
    setDraftImages([]);
    setShowUrlInput(false);
    setUrlDraft("");
  };

  const handleDelete = (idOrName: string) => {
    onChange(colorVariants.filter((v) => (v.id || v.name) !== idOrName));
    toast.success("Color variant removed");
    if (editingId === idOrName) {
      cancelEdit();
    }
  };

  // Direct upload photos for an existing configured variant
  const handleDirectFiles = async (files: FileList | null) => {
    if (!files?.length || !directTargetId) return;
    setUploading(true);
    const newUploaded: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const res = await uploadProductImage(file);
        if (res) newUploaded.push(res);
      } catch (e: any) {
        toast.error(e?.message || "Failed to upload photo");
      }
    }
    setUploading(false);
    if (newUploaded.length > 0) {
      onChange(
        colorVariants.map((v) => {
          if ((v.id || v.name) === directTargetId) {
            const currentImgs = getVariantImages(v);
            const combined = [...currentImgs, ...newUploaded];
            return {
              ...v,
              images: combined,
              imageUrl: combined[0] || "",
            };
          }
          return v;
        }),
      );
      toast.success(`Added ${newUploaded.length} photo(s) to color`);
    }
    if (directFileInputRef.current) directFileInputRef.current.value = "";
    setDirectTargetId(null);
  };

  const triggerDirectUpload = (variantId: string) => {
    setDirectTargetId(variantId);
    directFileInputRef.current?.click();
  };

  const handleRemovePhoto = (variantId: string, imageIndex: number) => {
    onChange(
      colorVariants.map((v) => {
        if ((v.id || v.name) === variantId) {
          const currentImgs = getVariantImages(v);
          const filtered = currentImgs.filter((_, idx) => idx !== imageIndex);
          return {
            ...v,
            images: filtered,
            imageUrl: filtered[0] || "",
          };
        }
        return v;
      }),
    );
    toast.success("Photo removed");
  };

  const triggerReplacePhoto = (variantId: string, imageIndex: number) => {
    setReplaceTarget({ variantId, imageIndex });
    replaceFileInputRef.current?.click();
  };

  const handleReplaceFile = async (file: File) => {
    if (!replaceTarget) return;
    try {
      setUploading(true);
      const res = await uploadProductImage(file);
      if (res) {
        onChange(
          colorVariants.map((v) => {
            if ((v.id || v.name) === replaceTarget.variantId) {
              const currentImgs = [...getVariantImages(v)];
              currentImgs[replaceTarget.imageIndex] = res;
              return {
                ...v,
                images: currentImgs,
                imageUrl: currentImgs[0] || "",
              };
            }
            return v;
          }),
        );
        toast.success("Photo replaced successfully");
      }
    } catch (e: any) {
      toast.error(e?.message || "Failed to replace photo");
    } finally {
      setUploading(false);
      if (replaceFileInputRef.current) replaceFileInputRef.current.value = "";
      setReplaceTarget(null);
    }
  };

  const handleMakeCoverPhoto = (variantId: string, imageIndex: number) => {
    onChange(
      colorVariants.map((v) => {
        if ((v.id || v.name) === variantId) {
          const currentImgs = [...getVariantImages(v)];
          const [target] = currentImgs.splice(imageIndex, 1);
          const updated = [target, ...currentImgs];
          return {
            ...v,
            images: updated,
            imageUrl: updated[0] || "",
          };
        }
        return v;
      }),
    );
    toast.success("Cover photo updated");
  };

  const handleMovePhoto = (variantId: string, fromIndex: number, toIndex: number) => {
    onChange(
      colorVariants.map((v) => {
        if ((v.id || v.name) === variantId) {
          const currentImgs = [...getVariantImages(v)];
          if (toIndex < 0 || toIndex >= currentImgs.length) return v;
          const [target] = currentImgs.splice(fromIndex, 1);
          currentImgs.splice(toIndex, 0, target);
          return {
            ...v,
            images: currentImgs,
            imageUrl: currentImgs[0] || "",
          };
        }
        return v;
      }),
    );
  };

  return (
    <div className="space-y-6">
      {/* Hidden file input for direct photo addition to an existing color card */}
      <input
        ref={directFileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        multiple
        className="hidden"
        onChange={(e) => handleDirectFiles(e.target.files)}
      />

      {/* Hidden file input for replacing an individual photo */}
      <input
        ref={replaceFileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleReplaceFile(file);
        }}
      />

      {/* 1. Add / Edit Color Variant Builder */}
      <div className="rounded-2xl border border-border/80 bg-secondary/15 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
          <div className="flex items-center gap-2">
            <span
              className="h-4 w-4 rounded-full border border-black/20 shadow-2xs"
              style={{ backgroundColor: draftHex }}
            />
            <h5 className="text-xs font-bold uppercase tracking-wider text-foreground">
              {editingId ? "Edit Color Variant" : "Add Color Variant"}
            </h5>
          </div>
          {editingId && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={cancelEdit}
              className="h-7 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Cancel Edit
            </Button>
          )}
        </div>

        {/* Color Name + Hex Picker */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-foreground">Color Name</Label>
            <Input
              placeholder="e.g. Black, Blue, Red, White"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              className="h-9 text-xs"
            />
            {/* Quick preset buttons */}
            <div className="flex flex-wrap gap-1 pt-1">
              {COLOR_PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => {
                    setDraftName(p.name);
                    setDraftHex(p.hex);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full border border-black/20 shadow-2xs shrink-0"
                    style={{ backgroundColor: p.hex }}
                  />
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-foreground">Color Swatch (Hex)</Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={draftHex}
                onChange={(e) => setDraftHex(e.target.value)}
                className="h-9 w-12 cursor-pointer rounded-lg border border-border bg-background p-1"
                title="Pick swatch color"
              />
              <Input
                placeholder="#000000"
                value={draftHex}
                onChange={(e) => setDraftHex(e.target.value)}
                className="h-9 font-mono text-xs uppercase"
              />
            </div>
          </div>
        </div>

        {/* Photos Upload Zone for Draft */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-semibold text-foreground">
              Photos for this Color ({draftImages.length})
            </Label>
            <button
              type="button"
              onClick={() => setShowUrlInput((v) => !v)}
              className="text-[11px] text-primary hover:underline flex items-center gap-1 cursor-pointer font-medium"
            >
              <LinkIcon className="h-3 w-3" />
              {showUrlInput ? "Hide URL input" : "Add photo via URL"}
            </button>
          </div>

          {showUrlInput && (
            <div className="flex gap-2 pb-1">
              <Input
                placeholder="Paste direct photo link (https://...)"
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddDraftUrl();
                  }
                }}
                className="h-8 text-xs"
              />
              <Button
                type="button"
                size="sm"
                onClick={handleAddDraftUrl}
                className="h-8 shrink-0 text-xs gap-1 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </Button>
            </div>
          )}

          {/* Hidden file input for draft */}
          <input
            ref={draftFileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            multiple
            className="hidden"
            onChange={(e) => handleDraftFiles(e.target.files)}
          />

          {/* Drag & Drop Upload Zone */}
          <div
            onClick={() => !uploading && draftFileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleDraftFiles(e.dataTransfer.files);
            }}
            className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-background/50 p-5 text-center transition-colors hover:border-foreground/40 hover:bg-secondary/30"
          >
            {uploading ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" /> Processing uploaded photos…
              </div>
            ) : (
              <>
                <Upload className="h-6 w-6 text-muted-foreground/80 mb-1" />
                <span className="text-xs font-semibold text-foreground">
                  Upload photos for {draftName.trim() || "this color"}
                </span>
                <span className="text-[11px] text-muted-foreground mt-0.5">
                  Select multiple photos (Front, Back, Side, Model, Close-up) — PNG, JPG, or WebP
                </span>
              </>
            )}
          </div>

          {/* Draft Image Previews */}
          {draftImages.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5 pt-2">
              {draftImages.map((imgUrl, i) => (
                <div
                  key={`${imgUrl.slice(0, 30)}-${i}`}
                  className="group relative aspect-square rounded-xl border bg-secondary/30 overflow-hidden shadow-xs"
                >
                  <img
                    src={imgUrl}
                    alt={`Color photo ${i + 1}`}
                    className="h-full w-full object-contain p-1"
                  />

                  {i === 0 ? (
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-brand-red px-1.5 py-0.5 text-[9px] font-bold text-white shadow-xs">
                      Cover
                    </span>
                  ) : (
                    <button
                      type="button"
                      title="Make cover photo"
                      className="absolute left-1.5 top-1.5 rounded-full bg-background/90 p-1 text-muted-foreground opacity-90 transition-opacity hover:opacity-100 hover:text-amber-500 shadow-xs cursor-pointer"
                      onClick={() => handleDraftMakeCover(i)}
                    >
                      <Star className="h-3 w-3" />
                    </button>
                  )}

                  <button
                    type="button"
                    title="Remove photo"
                    className="absolute right-1.5 top-1.5 rounded-full bg-background/90 p-1 text-destructive opacity-90 transition-opacity hover:opacity-100 hover:bg-destructive/10 shadow-xs cursor-pointer"
                    onClick={() => handleDraftRemoveImage(i)}
                  >
                    <X className="h-3 w-3" />
                  </button>

                  {draftImages.length > 1 && (
                    <div className="absolute inset-x-1 bottom-1 flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        disabled={i === 0}
                        title="Move left"
                        onClick={() => handleDraftMove(i, i - 1)}
                        className="rounded-md bg-background/90 p-1 text-foreground hover:bg-background disabled:opacity-30 shadow-xs cursor-pointer"
                      >
                        <ChevronLeft className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={i === draftImages.length - 1}
                        title="Move right"
                        onClick={() => handleDraftMove(i, i + 1)}
                        className="rounded-md bg-background/90 p-1 text-foreground hover:bg-background disabled:opacity-30 shadow-xs cursor-pointer"
                      >
                        <ChevronRight className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Add/Update Button */}
        <div className="flex justify-end pt-1">
          <Button
            type="button"
            onClick={handleSave}
            disabled={uploading}
            className="gap-1.5 font-medium text-xs bg-foreground text-background hover:bg-foreground/90 cursor-pointer"
          >
            {editingId ? (
              <>Update Color Variant</>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" /> Add Color Variant
              </>
            )}
          </Button>
        </div>
      </div>

      {/* 2. List of Configured Color Variants */}
      <div className="space-y-3">
        <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
          <span>Configured Color Variants ({colorVariants.length})</span>
          <span className="text-[11px] normal-case text-muted-foreground font-normal">
            Each color has its own complete photo gallery
          </span>
        </Label>

        {colorVariants.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border/80 bg-secondary/10 p-6 text-center text-xs text-muted-foreground">
            No color variants added yet. Add colors above with their dedicated uploaded photos.
          </div>
        ) : (
          <div className="space-y-3">
            {colorVariants.map((v) => {
              const itemKey = v.id || v.name;
              const vImages = getVariantImages(v);
              const isBeingEdited = editingId === itemKey;

              return (
                <div
                  key={itemKey}
                  className={`rounded-2xl border transition-all shadow-xs ${
                    isBeingEdited
                      ? "border-primary/80 bg-primary/5 ring-1 ring-primary/30"
                      : "border-border/80 bg-card/80 hover:border-border"
                  } p-4 md:p-5 space-y-3.5`}
                >
                  {/* Top Bar of Color Variant Card */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 pb-3">
                    <div className="flex items-center gap-3">
                      <span
                        className="h-8 w-8 rounded-full border border-black/20 shadow-xs shrink-0"
                        style={{ backgroundColor: v.hex || "#333333" }}
                        title={v.hex || v.name}
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-base text-foreground tracking-wide">
                            {v.name}
                          </span>
                          {v.hex && (
                            <span className="text-[11px] font-mono uppercase rounded-md bg-secondary px-2 py-0.5 text-muted-foreground">
                              {v.hex}
                            </span>
                          )}
                          <span className="text-xs rounded-full bg-secondary/80 px-2.5 py-0.5 font-medium text-foreground">
                            {vImages.length} {vImages.length === 1 ? "photo" : "photos"}
                          </span>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          Dedicated photos displayed when {v.name} is selected on storefront
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => startEdit(v)}
                        className="h-8 px-2.5 text-xs gap-1.5 cursor-pointer hover:bg-secondary"
                        title="Edit name, hex or photos in builder"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                        Edit Color
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDelete(itemKey)}
                        className="h-8 px-2.5 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                        title="Delete this color variant"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  {/* Photo Gallery for this Color Variant */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        {v.name} Photos ({vImages.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => triggerDirectUpload(itemKey)}
                        disabled={uploading}
                        className="text-xs text-primary hover:underline flex items-center gap-1 font-medium cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add more photos
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 gap-3 pt-1">
                      {vImages.map((imgUrl, imgIdx) => (
                        <div
                          key={`${imgUrl.slice(0, 30)}-${imgIdx}`}
                          className="group relative aspect-square rounded-xl border bg-secondary/30 overflow-hidden shadow-xs"
                        >
                          <img
                            src={imgUrl}
                            alt={`${v.name} photo ${imgIdx + 1}`}
                            className="h-full w-full object-contain p-1"
                          />

                          {imgIdx === 0 ? (
                            <span className="absolute left-1.5 top-1.5 rounded-full bg-brand-red px-1.5 py-0.5 text-[9px] font-bold text-white shadow-xs">
                              Cover
                            </span>
                          ) : (
                            <button
                              type="button"
                              title="Make cover photo for this color"
                              className="absolute left-1.5 top-1.5 rounded-full bg-background/90 p-1 text-muted-foreground opacity-90 transition-opacity hover:opacity-100 hover:text-amber-500 shadow-xs cursor-pointer"
                              onClick={() => handleMakeCoverPhoto(itemKey, imgIdx)}
                            >
                              <Star className="h-3 w-3" />
                            </button>
                          )}

                          <div className="absolute right-1.5 top-1.5 flex items-center gap-1 opacity-90 group-hover:opacity-100 transition-opacity">
                            <button
                              type="button"
                              title="Replace photo"
                              className="rounded-full bg-background/90 p-1 text-foreground hover:bg-background shadow-xs cursor-pointer"
                              onClick={() => triggerReplacePhoto(itemKey, imgIdx)}
                            >
                              <Upload className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Remove photo"
                              className="rounded-full bg-background/90 p-1 text-destructive hover:bg-destructive/10 shadow-xs cursor-pointer"
                              onClick={() => handleRemovePhoto(itemKey, imgIdx)}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>

                          {/* Reorder arrows on hover */}
                          {vImages.length > 1 && (
                            <div className="absolute inset-x-1 bottom-1 flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity pointer-events-auto">
                              <button
                                type="button"
                                disabled={imgIdx === 0}
                                title="Move left"
                                onClick={() => handleMovePhoto(itemKey, imgIdx, imgIdx - 1)}
                                className="rounded-md bg-background/90 p-1 text-foreground hover:bg-background disabled:opacity-30 shadow-xs cursor-pointer"
                              >
                                <ChevronLeft className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={imgIdx === vImages.length - 1}
                                title="Move right"
                                onClick={() => handleMovePhoto(itemKey, imgIdx, imgIdx + 1)}
                                className="rounded-md bg-background/90 p-1 text-foreground hover:bg-background disabled:opacity-30 shadow-xs cursor-pointer"
                              >
                                <ChevronRight className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}

                      {/* Direct "+ Add Photo" card button */}
                      <div
                        onClick={() => !uploading && triggerDirectUpload(itemKey)}
                        className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border/80 bg-secondary/15 p-2 text-center transition-colors hover:border-foreground/40 hover:bg-secondary/35"
                        title={`Upload more photos for ${v.name}`}
                      >
                        <Plus className="h-5 w-5 text-muted-foreground" />
                        <span className="text-[11px] font-medium text-muted-foreground">Add Photo</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

const EMPTY_FORM: ProductFormValues = {
  title: "",
  description: "",
  detailsHtml: "",
  price: "",
  mrp: "",
  isTaxInclusive: true,
  category: "Oversized Tees",
  subcategory: "",
  collection: "",
  fit: "",
  department: "men",
  productionType: "dtf",
  isFeatured: false,
  isBestSeller: false,
  isLimitedEdition: false,
  images: [],
  colors: ["Black"],
  colorVariants: [],
  sizes: ["S", "M", "L", "XL", "XXL"],
  tags: ["Featured"],
  stock: "25",
  isActive: true,
  highlights: [],
  specifications: [],
  offers: [],
  features: [],
  careInstructions: [],
  manufacturingInfo: { country_of_origin: "India", manufacturer: "", marketed_by: "", customer_care: "" },
  sizeMeasurements: OVERSIZED_TEE_SIZE_CHART.map((r) => ({ ...r })),
  sku: "",
  slug: "",
  frontShowcaseImage: "",
  backShowcaseImage: "",
  frontShowcaseTitle: "FRONT",
  frontShowcaseSubtitle: "Minimal & Clean",
  backShowcaseTitle: "BACK",
  backShowcaseSubtitle: "Bold Statement",
};

export function ProductForm({
  heading,
  submitLabel,
  initial,
  onSubmit,
  onCancel,
}: {
  heading: string;
  submitLabel: string;
  initial?: ProductFormValues;
  onSubmit: (values: ProductFormValues) => Promise<void>;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<ProductFormValues>(() => ({
    ...(initial ?? EMPTY_FORM),
    colorVariants: initial?.colorVariants ?? [],
    department: initial?.department || "men",
    productionType: initial?.productionType || (initial as any)?.production_type || "dtf",
    subcategory: initial?.subcategory || "",
    collection: initial?.collection || "",
    fit: initial?.fit || "",
    isFeatured: Boolean(initial?.isFeatured),
    isBestSeller: Boolean(initial?.isBestSeller),
    isLimitedEdition: Boolean(initial?.isLimitedEdition),
    mrp: initial?.mrp ?? "",
    isTaxInclusive: initial?.isTaxInclusive !== false,
    highlights: initial?.highlights ?? [],
    specifications: initial?.specifications ?? [],
    offers: initial?.offers ?? [],
    features: initial?.features ?? [],
    careInstructions: initial?.careInstructions ?? [],
    manufacturingInfo: initial?.manufacturingInfo ?? {
      country_of_origin: "India",
      manufacturer: "",
      marketed_by: "",
      customer_care: "",
    },
    sizeMeasurements:
      initial?.sizeMeasurements ??
      (EMPTY_FORM.sizeMeasurements ?? []).map((r) => ({ ...r })),
    detailsHtml: initial?.detailsHtml ?? "",
    sku: initial?.sku ?? "",
    slug: initial?.slug ?? "",
    frontShowcaseImage: initial?.frontShowcaseImage ?? "",
    backShowcaseImage: initial?.backShowcaseImage ?? "",
    frontShowcaseTitle: initial?.frontShowcaseTitle ?? "FRONT",
    frontShowcaseSubtitle: initial?.frontShowcaseSubtitle ?? "Minimal & Clean",
    backShowcaseTitle: initial?.backShowcaseTitle ?? "BACK",
    backShowcaseSubtitle: initial?.backShowcaseSubtitle ?? "Bold Statement",
  }));
  const [sizeStock, setSizeStock] = useState<Record<string, number>>(() => {
    if (initial?.sizeStock) return initial.sizeStock;
    const initialSizes = initial?.sizes || ["S", "M", "L", "XL", "XXL"];
    const total = Number(initial?.stock || 0);
    const base = initialSizes.length ? Math.floor(total / initialSizes.length) : 0;
    const rem = initialSizes.length ? total % initialSizes.length : 0;
    const res: Record<string, number> = {};
    initialSizes.forEach((s, idx) => {
      res[s] = base + (idx < rem ? 1 : 0);
    });
    return res;
  });
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof ProductFormValues>(key: K, value: ProductFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const isOversized = isOversizedTeeProduct({
    category: values.category,
    subcategory: values.subcategory,
    collection: values.collection,
    fit: values.fit,
    title: values.title,
    tags: values.tags,
    specifications: values.specifications,
  });

  const isDenim =
    values.category.trim().toLowerCase() === "denim" ||
    (values.collection || "").trim().toLowerCase() === "denim";

  const isExactOversizedDefault = (items?: GarmentMeasurement[]) => {
    if (!Array.isArray(items) || items.length !== OVERSIZED_TEE_SIZE_CHART.length) return false;
    return OVERSIZED_TEE_SIZE_CHART.every((dRow, idx) => {
      const r = items[idx];
      if (!r) return false;
      return (
        String(r.size || "").trim().toUpperCase() === dRow.size &&
        String(r.chest ?? "") === String(dRow.chest) &&
        String(r.length ?? "") === String(dRow.length) &&
        String(r.shoulder ?? "") === String(dRow.shoulder) &&
        String(getSleeveMeasurement(r) ?? "") === String(dRow.sleeveLength)
      );
    });
  };

  const handleCategorySelectChange = (nextCategory: string) => {
    const nextIsDenim = nextCategory.trim().toLowerCase() === "denim";
    const nextIsOversized = isOversizedTeeProduct({
      category: nextCategory,
      subcategory: values.subcategory,
      collection: nextIsDenim ? "denim" : values.collection,
      fit: values.fit,
      title: values.title,
      tags: values.tags,
      specifications: values.specifications,
    });
    setValues((prev) => {
      const next: ProductFormValues = {
        ...prev,
        category: nextCategory,
        collection: nextIsDenim ? "denim" : prev.collection,
        fit: nextIsDenim ? prev.fit || "Baggy" : prev.fit,
      };
      if (!initial) {
        if (nextIsOversized && (!prev.sizeMeasurements || prev.sizeMeasurements.length === 0)) {
          next.sizeMeasurements = OVERSIZED_TEE_SIZE_CHART.map((r) => ({ ...r }));
        } else if (!nextIsOversized && isExactOversizedDefault(prev.sizeMeasurements)) {
          next.sizeMeasurements = [];
        }
      }
      const hasTeeDefaults =
        prev.sizes.length === 5 &&
        ["S", "M", "L", "XL", "XXL"].every((s) => prev.sizes.includes(s));
      const hasDenimDefaults =
        prev.sizes.length === 5 &&
        ["28", "30", "32", "34", "36"].every((s) => prev.sizes.includes(s));

      if (nextIsDenim && (hasTeeDefaults || prev.sizes.length === 0)) {
        next.sizes = ["28", "30", "32", "34", "36"];
        setSizeStock((ss) => {
          const total = Math.max(0, Number(prev.stock || 25));
          const base = Math.floor(total / 5);
          const rem = total % 5;
          const out: Record<string, number> = {};
          ["28", "30", "32", "34", "36"].forEach((sz, idx) => {
            out[sz] = ss[sz] ?? base + (idx < rem ? 1 : 0);
          });
          return out;
        });
      } else if (!nextIsDenim && hasDenimDefaults) {
        next.sizes = ["S", "M", "L", "XL", "XXL"];
        setSizeStock((ss) => {
          const total = Math.max(0, Number(prev.stock || 25));
          const base = Math.floor(total / 5);
          const rem = total % 5;
          const out: Record<string, number> = {};
          ["S", "M", "L", "XL", "XXL"].forEach((sz, idx) => {
            out[sz] = ss[sz] ?? base + (idx < rem ? 1 : 0);
          });
          return out;
        });
      }
      return next;
    });
  };

  const handleSizesChange = (newSizes: string[]) => {
    set("sizes", newSizes);
    setSizeStock((prev) => {
      const next: Record<string, number> = {};
      newSizes.forEach((s) => {
        next[s] = prev[s] ?? 0;
      });
      // Update total stock to match
      const sum = Object.values(next).reduce((a, b) => a + b, 0);
      set("stock", String(sum));
      return next;
    });
  };

  const handleSizeQtyChange = (size: string, qty: number) => {
    const safeQty = Math.max(0, Math.round(qty) || 0);
    const next = { ...sizeStock, [size]: safeQty };
    setSizeStock(next);
    const total = Object.values(next).reduce((a, b) => a + b, 0);
    set("stock", String(total));
  };

  const handleTotalStockChange = (newTotalStr: string) => {
    set("stock", newTotalStr);
    const total = Math.max(0, parseInt(newTotalStr, 10) || 0);
    const sList = values.sizes.length ? values.sizes : ["Default"];
    const base = Math.floor(total / sList.length);
    const rem = total % sList.length;
    const next: Record<string, number> = {};
    sList.forEach((s, idx) => {
      next[s] = base + (idx < rem ? 1 : 0);
    });
    setSizeStock(next);
  };

  // Pricing calculations
  const sellingPriceNum = Number(values.price) || 0;
  const mrpNum = values.mrp ? Number(values.mrp) : 0;
  const hasMrp = mrpNum > 0;
  const isPriceHigherThanMrp = hasMrp && sellingPriceNum > mrpNum;
  const discountAmt = hasMrp && sellingPriceNum <= mrpNum ? mrpNum - sellingPriceNum : 0;
  const discountPct = hasMrp && mrpNum > 0 ? Math.round((discountAmt / mrpNum) * 100) : 0;

  return (
    <form
      className="space-y-6 rounded-2xl border border-border/80 bg-card p-5 md:p-6 shadow-sm animate-in fade-in-50 duration-200"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!values.title.trim()) {
          toast.error("Product name is required");
          return;
        }
        const price = Number(values.price);
        if (!values.price.trim() || !Number.isFinite(price) || price < 0) {
          toast.error("Price is required and must be a number ≥ 0");
          return;
        }
        if (values.mrp && values.mrp.trim()) {
          const mrp = Number(values.mrp);
          if (!Number.isFinite(mrp) || mrp < 0) {
            toast.error("MRP must be a valid positive number");
            return;
          }
          if (price > mrp) {
            toast.error(`Selling price (₹${price}) cannot exceed MRP (₹${mrp})`);
            return;
          }
        }
        const stock = Number(values.stock);
        if (!Number.isFinite(stock) || stock < 0) {
          toast.error("Stock must be a number ≥ 0");
          return;
        }
        setBusy(true);
        try {
          await onSubmit({
            ...values,
            title: values.title.trim(),
            description: values.description.trim(),
            detailsHtml: values.detailsHtml?.trim() || "",
            mrp: values.mrp ? values.mrp.trim() : undefined,
            isTaxInclusive: values.isTaxInclusive !== false,
            highlights: values.highlights ?? [],
            specifications: values.specifications ?? [],
            offers: values.offers ?? [],
            features: values.features ?? [],
            careInstructions: values.careInstructions ?? [],
            manufacturingInfo: values.manufacturingInfo,
            sizeMeasurements: values.sizeMeasurements ?? [],
            sizeStock,
            sku: values.sku?.trim() || undefined,
            slug: values.slug?.trim() || undefined,
            frontShowcaseImage: values.frontShowcaseImage?.trim() || undefined,
            backShowcaseImage: values.backShowcaseImage?.trim() || undefined,
            frontShowcaseTitle: values.frontShowcaseTitle?.trim() || "FRONT",
            frontShowcaseSubtitle: values.frontShowcaseSubtitle?.trim() || "Minimal & Clean",
            backShowcaseTitle: values.backShowcaseTitle?.trim() || "BACK",
            backShowcaseSubtitle: values.backShowcaseSubtitle?.trim() || "Bold Statement",
          });
        } catch (err) {
          toast.error((err as Error).message || "Something went wrong");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 pb-4">
        <div>
          <h3 className="font-bold text-xl tracking-tight">{heading}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Configure product catalog data, media, pricing, offers, technical specifications, and size measurements.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy} className="bg-foreground text-background hover:bg-foreground/90 font-medium">
            {busy ? "Saving…" : submitLabel}
          </Button>
        </div>
      </div>

      {/* 1. BASIC PRODUCT INFORMATION */}
      <div className="space-y-4 rounded-xl border border-border/80 bg-card/60 p-4 md:p-5">
        <h4 className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-secondary text-[10px] font-bold text-foreground">
            1
          </span>
          Basic Product Information & Classification
        </h4>
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
          <div className="sm:col-span-2 md:col-span-1">
            <Label className="text-xs font-semibold">Product Name *</Label>
            <Input
              value={values.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder="e.g. Oversized Graphic Streetwear Tee"
              className="mt-1"
              required
            />
          </div>

          <div>
            <Label className="text-xs font-semibold">Department *</Label>
            <select
              value={values.department}
              onChange={(e) => set("department", e.target.value as "men" | "women" | "unisex")}
              className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              required
            >
              <option value="men">Men</option>
              <option value="women">Women</option>
              <option value="unisex">Unisex (Both Men &amp; Women)</option>
            </select>
          </div>

          <div>
            <Label className="text-xs font-semibold">Printing / Production Type *</Label>
            <select
              value={values.productionType || "dtf"}
              onChange={(e) => set("productionType", e.target.value as "dtf" | "embroidery")}
              className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              required
            >
              <option value="dtf">DTF Printing</option>
              <option value="embroidery">Embroidery</option>
            </select>
          </div>

          <div>
            <Label className="text-xs font-semibold">Category</Label>
            <div className="mt-1 space-y-1.5">
              <select
                value={
                  [
                    "Oversized Tees",
                    "Graphic Tees",
                    "Baby Tees",
                    "Embroidery",
                    "Hoodies",
                    "denim",
                    "Accessories",
                  ].find((c) => c.toLowerCase() === values.category.trim().toLowerCase()) ||
                  "__custom__"
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "__custom__") {
                    set("category", "");
                  } else {
                    handleCategorySelectChange(val);
                  }
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="Oversized Tees">Oversized Tees</option>
                <option value="Graphic Tees">Graphic Tees</option>
                <option value="Baby Tees">Baby Tees</option>
                <option value="Embroidery">Embroidery</option>
                <option value="Hoodies">Hoodies</option>
                <option value="denim">Denim</option>
                <option value="Accessories">Accessories</option>
                <option value="__custom__">Custom Category...</option>
              </select>
              {![
                "oversized tees",
                "graphic tees",
                "baby tees",
                "embroidery",
                "hoodies",
                "denim",
                "accessories",
              ].includes(values.category.trim().toLowerCase()) && (
                <Input
                  value={values.category}
                  onChange={(e) => handleCategorySelectChange(e.target.value)}
                  placeholder="Enter custom category name"
                  className="h-8 text-xs"
                />
              )}
            </div>
          </div>

          {isDenim && (
            <div>
              <Label className="text-xs font-semibold">Denim Fit *</Label>
              <select
                value={values.fit || "Baggy"}
                onChange={(e) => set("fit", e.target.value)}
                className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                required
              >
                <option value="Baggy">Baggy</option>
                <option value="Cargo">Cargo</option>
                <option value="Wide-Leg">Wide-Leg</option>
                <option value="Straight">Straight</option>
                <option value="Distressed">Distressed</option>
              </select>
            </div>
          )}

          <div>
            <Label className="text-xs font-semibold">Subcategory</Label>
            <Input
              value={values.subcategory || ""}
              onChange={(e) => set("subcategory", e.target.value)}
              placeholder={isDenim ? "e.g. Vintage Wash, Raw Indigo, Black" : "e.g. Crop, Acid Wash, Graphic"}
              className="mt-1"
            />
          </div>

          <div>
            <Label className="text-xs font-semibold">Collection</Label>
            <Input
              value={values.collection || ""}
              onChange={(e) => set("collection", e.target.value)}
              placeholder={isDenim ? "denim" : "e.g. Summer Drop, Anime Series, denim"}
              className="mt-1"
            />
          </div>

          <div>
            <Label className="text-xs font-semibold">SKU (Stock Keeping Unit)</Label>
            <Input
              value={values.sku ?? ""}
              onChange={(e) => set("sku", e.target.value)}
              placeholder="e.g. RIO-TEE-GOJO-001"
              className="mt-1"
            />
          </div>

          <div>
            <Label className="text-xs font-semibold">URL Slug / Handle</Label>
            <Input
              value={values.slug ?? ""}
              onChange={(e) => set("slug", e.target.value)}
              placeholder="e.g. satoru-gojo-anime-graphic-t-shirt"
              className="mt-1"
            />
          </div>

          <div className="flex flex-col justify-center gap-2 pt-1 sm:col-span-2">
            <label className="flex items-center gap-2 text-sm cursor-pointer select-none font-medium">
              <input
                type="checkbox"
                checked={values.isActive}
                onChange={(e) => set("isActive", e.target.checked)}
                className="h-4 w-4 rounded border-border accent-foreground"
              />
              <span>Active (visible on storefront)</span>
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer select-none font-medium">
              <input
                type="checkbox"
                checked={Boolean(values.isFeatured)}
                onChange={(e) => set("isFeatured", e.target.checked)}
                className="h-4 w-4 rounded border-border accent-foreground"
              />
              <span>Featured product</span>
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer select-none font-semibold text-brand-red">
              <input
                type="checkbox"
                checked={Boolean(values.isBestSeller)}
                onChange={(e) => set("isBestSeller", e.target.checked)}
                className="h-4 w-4 rounded border-brand-red accent-brand-red"
              />
              <span>Mark as Best Seller (shown on Category Best Sellers page)</span>
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer select-none font-semibold text-zinc-900 dark:text-zinc-100">
              <input
                type="checkbox"
                checked={Boolean(values.isLimitedEdition)}
                onChange={(e) => set("isLimitedEdition", e.target.checked)}
                className="h-4 w-4 rounded border-brand-red accent-brand-red"
              />
              <span>Limited Edition (shown on Archive Drops page)</span>
            </label>
          </div>
        </div>
      </div>

      {/* 2. PRICING & MRP SYSTEM */}
      <div className="space-y-4 rounded-xl border border-border/80 bg-card/60 p-4 md:p-5">
        <h4 className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-secondary text-[10px] font-bold text-foreground">
            2
          </span>
          Pricing & MRP System
        </h4>

        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
          <div>
            <Label className="text-xs font-semibold">Selling / Offer Price (INR) *</Label>
            <Input
              type="number"
              min={0}
              step="1"
              value={values.price}
              onChange={(e) => set("price", e.target.value)}
              placeholder="e.g. 1199"
              className="mt-1"
              required
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              Final selling price charged to customer
            </p>
          </div>

          <div>
            <Label className="text-xs font-semibold">Original MRP (INR)</Label>
            <Input
              type="number"
              min={0}
              step="1"
              value={values.mrp ?? ""}
              onChange={(e) => set("mrp", e.target.value)}
              placeholder="e.g. 1999"
              className={`mt-1 ${isPriceHigherThanMrp ? "border-destructive ring-1 ring-destructive" : ""}`}
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              Struck-through price on product page
            </p>
          </div>

          {/* Auto-calculated Discount Card */}
          <div className="rounded-xl border border-border/80 bg-secondary/30 p-3.5 flex flex-col justify-center">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Auto-Calculated Discount
            </span>
            {isPriceHigherThanMrp ? (
              <span className="text-xs font-bold text-destructive mt-1">
                ⚠️ Selling Price exceeds MRP!
              </span>
            ) : hasMrp && discountAmt > 0 ? (
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-base font-extrabold text-emerald-500">
                  {discountPct}% OFF
                </span>
                <span className="text-xs text-muted-foreground">
                  (Save ₹{discountAmt})
                </span>
              </div>
            ) : hasMrp && discountAmt === 0 ? (
              <span className="text-xs font-medium text-muted-foreground mt-1">
                Selling price equals MRP (0% discount)
              </span>
            ) : (
              <span className="text-xs text-muted-foreground mt-1">
                Enter MRP to auto-calculate discount
              </span>
            )}
          </div>
        </div>

        <div className="pt-2 border-t border-border/50">
          <label className="flex items-center gap-2 text-xs cursor-pointer select-none font-medium">
            <input
              type="checkbox"
              checked={values.isTaxInclusive !== false}
              onChange={(e) => set("isTaxInclusive", e.target.checked)}
              className="h-4 w-4 rounded border-border accent-foreground"
            />
            <span>Inclusive of all Taxes (displays "Inclusive of all Taxes" on product page)</span>
          </label>
        </div>
      </div>

      {/* 3. OFFERS */}
      <ProductOffersEditor
        offers={values.offers ?? []}
        onChange={(next) => set("offers", next)}
      />

      {/* 4. PRODUCT IMAGES */}
      <div className="space-y-4 rounded-xl border border-border/80 bg-card/60 p-4 md:p-5">
        <h4 className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-secondary text-[10px] font-bold text-foreground">
            4
          </span>
          Product Photos & Media
        </h4>
        <ImageManager images={values.images} onChange={(v) => set("images", v)} />
      </div>

      {/* 5. PRODUCT SHOWCASE IMAGES (FRONT & BACK) */}
      <ProductShowcaseImagesEditor
        frontImage={values.frontShowcaseImage}
        backImage={values.backShowcaseImage}
        frontTitle={values.frontShowcaseTitle}
        frontSubtitle={values.frontShowcaseSubtitle}
        backTitle={values.backShowcaseTitle}
        backSubtitle={values.backShowcaseSubtitle}
        availableImages={values.images}
        onChangeFrontImage={(url) => set("frontShowcaseImage", url)}
        onChangeBackImage={(url) => set("backShowcaseImage", url)}
        onChangeFrontTitle={(val) => set("frontShowcaseTitle", val)}
        onChangeFrontSubtitle={(val) => set("frontShowcaseSubtitle", val)}
        onChangeBackTitle={(val) => set("backShowcaseTitle", val)}
        onChangeBackSubtitle={(val) => set("backShowcaseSubtitle", val)}
      />

      {/* 6. PRODUCT COLORS / COLOR VARIANTS */}
      <div className="space-y-4 rounded-xl border border-border/80 bg-card/60 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-secondary text-[10px] font-bold text-foreground">
              6
            </span>
            Product Colors / Color Variants
          </h4>
          <span className="text-xs text-muted-foreground">
            Each color has its own actual uploaded image for storefront swatches.
          </span>
        </div>
        <ProductColorVariantsEditor
          colorVariants={values.colorVariants ?? []}
          onChange={(nextCv) => {
            set("colorVariants", nextCv);
            const cvNames = nextCv.map((c) => c.name.trim()).filter(Boolean);
            if (cvNames.length > 0) {
              set("colors", Array.from(new Set([...values.colors, ...cvNames])));
            }
          }}
        />
      </div>

      {/* 7. VARIANTS & OPTIONS */}
      <div className="space-y-4 rounded-xl border border-border/80 bg-card/60 p-4 md:p-5">
        <h4 className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-secondary text-[10px] font-bold text-foreground">
            7
          </span>
          Variants & Options
        </h4>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ChipInput
              label={isDenim ? "Available Waist Sizes (28–36)" : "Available sizes"}
              values={values.sizes}
              onChange={handleSizesChange}
              placeholder={isDenim ? "28, 30, 32, 34, 36…" : "XS, S, M, L, XL, XXL…"}
              suggestions={isDenim ? ["28", "30", "32", "34", "36"] : ["XS", "S", "M", "L", "XL", "XXL"]}
            />
          </div>

          <ChipInput
            label="Colors"
            values={values.colors}
            onChange={(v) => set("colors", v)}
            placeholder="Black, Maroon…"
            suggestions={["Black", "White", "Maroon", "Olive Green"]}
          />
          <ChipInput
            label="Tags & Search Keywords"
            values={values.tags}
            onChange={(v) => set("tags", v)}
            placeholder="anime, streetwear, dtf, bestseller…"
          />
        </div>
      </div>

      {/* 8. INVENTORY */}
      <div className="space-y-4 rounded-xl border border-border/80 bg-card/60 p-4 md:p-5">
        <h4 className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-secondary text-[10px] font-bold text-foreground">
            8
          </span>
          Inventory & Stock Allocation
        </h4>
        <div className="max-w-xs">
          <Label className="text-xs font-semibold">Total Stock Quantity</Label>
          <Input
            type="number"
            min={0}
            value={values.stock}
            onChange={(e) => handleTotalStockChange(e.target.value)}
            className="mt-1"
          />
        </div>

        {/* Per-size stock breakdown */}
        {values.sizes.length > 0 && (
          <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
            <Label className="text-xs font-semibold uppercase text-muted-foreground">
              Stock Breakdown per Size (Total: {values.stock})
            </Label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {values.sizes.map((sz) => (
                <div key={sz} className="rounded-md border bg-card p-2 text-center">
                  <div className="text-xs font-bold mb-1">{sz}</div>
                  <Input
                    type="number"
                    min={0}
                    value={sizeStock[sz] ?? 0}
                    onChange={(e) => handleSizeQtyChange(sz, parseInt(e.target.value, 10) || 0)}
                    className="h-8 text-center text-xs"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 9. SIZE MEASUREMENTS */}
      <ProductMeasurementsEditor
        measurements={values.sizeMeasurements ?? []}
        onChange={(next) => set("sizeMeasurements", next)}
        isOversized={isOversized}
      />

      {/* 10. KEY HIGHLIGHTS */}
      <KeyHighlightsEditor
        highlights={values.highlights ?? []}
        onChange={(next) => set("highlights", next)}
      />

      {/* 11. PRODUCT SPECIFICATIONS */}
      <ProductSpecificationsEditor
        specifications={values.specifications ?? []}
        onChange={(next) => set("specifications", next)}
      />

      {/* 12. PRODUCT DESCRIPTION */}
      <ProductDescriptionEditor
        description={values.description}
        detailsHtml={values.detailsHtml}
        onChangeDescription={(next) => set("description", next)}
        onChangeDetailsHtml={(next) => set("detailsHtml", next)}
      />

      {/* 13. KEY FEATURES & BENEFITS */}
      <ProductFeaturesEditor
        features={values.features ?? []}
        onChange={(next) => set("features", next)}
      />

      {/* 14. CARE INSTRUCTIONS */}
      <ProductCareEditor
        careInstructions={values.careInstructions ?? []}
        onChange={(next) => set("careInstructions", next)}
      />

      {/* 15. MANUFACTURING INFORMATION */}
      <ProductManufacturingEditor
        manufacturingInfo={values.manufacturingInfo}
        onChange={(next) => set("manufacturingInfo", next)}
      />

      {/* 14. BOTTOM ACTIONS */}
      <div className="flex items-center justify-end gap-3 pt-3 border-t border-border">
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={busy}
          className="bg-foreground text-background hover:bg-foreground/90 px-6 font-semibold"
        >
          {busy ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
