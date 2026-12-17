import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Eye,
  ImagePlus,
  Laptop,
  Megaphone,
  RotateCcw,
  Save,
  Smartphone,
  Trash2,
} from "lucide-react";
import {
  adminGetCouponPopupAnalytics,
  adminGetCouponPopupSettings,
  adminResetCouponPopupSettings,
  adminSaveCouponPopupSettings,
  DEFAULT_COUPON_POPUP_SETTINGS,
  type CouponRecord,
  type PopupFrequency,
  type PopupPageVisibilityMode,
  type PopupPosition,
} from "@/lib/coupons.functions";
import { formatInrAmount } from "@/lib/coupon-engine";
import { uploadHeroMedia, validateHeroMediaFile } from "@/lib/hero-media";
import { CouponPopupCard } from "@/components/coupons/auto-coupon-popup";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";

interface CouponPopupSettingsPanelProps {
  coupons: CouponRecord[];
  onSwitchToCoupons?: () => void;
}

const PUBLIC_PAGE_PRESETS = [
  { label: "Homepage", path: "/" },
  { label: "Shop All", path: "/shop" },
  { label: "Men", path: "/collections/men" },
  { label: "Women", path: "/collections/women" },
  { label: "Denim", path: "/collections/denim" },
  { label: "Pairs", path: "/collections/pairs" },
  { label: "Limited Edition", path: "/collections/limited-edition" },
  { label: "Product Pages", path: "/product/*" },
];

function isCouponPopupEligible(c: CouponRecord, now = Date.now()): boolean {
  if (c.deletedAt) return false;
  if (!c.isActive || !c.showToShoppers) return false;
  if (c.startsAt && new Date(c.startsAt).getTime() > now) return false;
  if (c.expiresAt && new Date(c.expiresAt).getTime() < now) return false;
  if (c.usageLimit !== null && c.usageLimit > 0 && c.usedCount >= c.usageLimit) return false;
  return true;
}

function formatCouponDropdownLabel(c: CouponRecord): string {
  const disc =
    c.discountType === "percentage"
      ? `${c.discountValue}% OFF`
      : `${formatInrAmount(c.discountValue)} OFF`;
  const minText = c.minimumOrderValue > 0 ? ` · Min ${formatInrAmount(c.minimumOrderValue)}` : "";
  return `${c.code} — ${disc}${minText} (${c.name})`;
}

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(val: string): string | null {
  if (!val.trim()) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function CouponPopupSettingsPanel({
  coupons,
  onSwitchToCoupons,
}: CouponPopupSettingsPanelProps) {
  const qc = useQueryClient();
  const getSettingsFn = useServerFn(adminGetCouponPopupSettings);
  const saveSettingsFn = useServerFn(adminSaveCouponPopupSettings);
  const resetSettingsFn = useServerFn(adminResetCouponPopupSettings);
  const getAnalyticsFn = useServerFn(adminGetCouponPopupAnalytics);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { data: savedSettings, isLoading } = useQuery({
    queryKey: ["admin", "coupon-popup-settings"],
    queryFn: () => getSettingsFn(),
  });

  const { data: analytics } = useQuery({
    queryKey: ["admin", "coupon-popup-analytics"],
    queryFn: () => getAnalyticsFn(),
  });

  // Content State
  const [isEnabled, setIsEnabled] = useState(false);
  const [couponId, setCouponId] = useState<string>("");
  const [heading, setHeading] = useState(DEFAULT_COUPON_POPUP_SETTINGS.heading);
  const [subheading, setSubheading] = useState(DEFAULT_COUPON_POPUP_SETTINGS.subheading);
  const [description, setDescription] = useState(DEFAULT_COUPON_POPUP_SETTINGS.description);
  const [discountDisplayText, setDiscountDisplayText] = useState("");
  const [copyButtonText, setCopyButtonText] = useState("Copy Code");
  const [successNotificationText, setSuccessNotificationText] = useState("Coupon code copied!");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Appearance State
  const [bgColor, setBgColor] = useState(DEFAULT_COUPON_POPUP_SETTINGS.bgColor);
  const [headingColor, setHeadingColor] = useState(DEFAULT_COUPON_POPUP_SETTINGS.headingColor);
  const [descriptionColor, setDescriptionColor] = useState(
    DEFAULT_COUPON_POPUP_SETTINGS.descriptionColor,
  );
  const [buttonColor, setButtonColor] = useState(DEFAULT_COUPON_POPUP_SETTINGS.buttonColor);
  const [buttonTextColor, setButtonTextColor] = useState(
    DEFAULT_COUPON_POPUP_SETTINGS.buttonTextColor,
  );
  const [couponBoxColor, setCouponBoxColor] = useState(
    DEFAULT_COUPON_POPUP_SETTINGS.couponBoxColor,
  );
  const [popupPosition, setPopupPosition] = useState<PopupPosition>(
    DEFAULT_COUPON_POPUP_SETTINGS.popupPosition,
  );
  const [showProgressBar, setShowProgressBar] = useState(true);

  // Display State
  const [delaySeconds, setDelaySeconds] = useState<number>(1);
  const [durationSeconds, setDurationSeconds] = useState<number>(5);
  const [frequency, setFrequency] = useState<PopupFrequency>("once_per_session");
  const [startsAt, setStartsAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [pageVisibilityMode, setPageVisibilityMode] =
    useState<PopupPageVisibilityMode>("all_public");
  const [allowedPages, setAllowedPages] = useState<string[]>([]);
  const [showOnMobile, setShowOnMobile] = useState(true);
  const [showOnDesktop, setShowOnDesktop] = useState(true);

  // Preview Controls
  const [previewProgressKey, setPreviewProgressKey] = useState(1);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");

  useEffect(() => {
    if (!savedSettings) return;
    setIsEnabled(Boolean(savedSettings.isEnabled));
    setCouponId(savedSettings.couponId || "");
    setHeading(savedSettings.heading || DEFAULT_COUPON_POPUP_SETTINGS.heading);
    setSubheading(savedSettings.subheading ?? DEFAULT_COUPON_POPUP_SETTINGS.subheading);
    setDescription(savedSettings.description ?? DEFAULT_COUPON_POPUP_SETTINGS.description);
    setDiscountDisplayText(savedSettings.discountDisplayText || "");
    setCopyButtonText(savedSettings.copyButtonText || "Copy Code");
    setSuccessNotificationText(savedSettings.successNotificationText || "Coupon code copied!");
    setImageUrl(savedSettings.imageUrl || null);
    setBgColor(savedSettings.bgColor || DEFAULT_COUPON_POPUP_SETTINGS.bgColor);
    setHeadingColor(savedSettings.headingColor || DEFAULT_COUPON_POPUP_SETTINGS.headingColor);
    setDescriptionColor(
      savedSettings.descriptionColor || DEFAULT_COUPON_POPUP_SETTINGS.descriptionColor,
    );
    setButtonColor(savedSettings.buttonColor || DEFAULT_COUPON_POPUP_SETTINGS.buttonColor);
    setButtonTextColor(
      savedSettings.buttonTextColor || DEFAULT_COUPON_POPUP_SETTINGS.buttonTextColor,
    );
    setCouponBoxColor(savedSettings.couponBoxColor || DEFAULT_COUPON_POPUP_SETTINGS.couponBoxColor);
    setPopupPosition(savedSettings.popupPosition || "bottom-right");
    setShowProgressBar(savedSettings.showProgressBar !== false);
    setDelaySeconds(savedSettings.delaySeconds ?? 1);
    setDurationSeconds(savedSettings.displayDurationSeconds || 5);
    setFrequency(savedSettings.frequency || "once_per_session");
    setStartsAt(toDatetimeLocalValue(savedSettings.startsAt));
    setExpiresAt(toDatetimeLocalValue(savedSettings.expiresAt));
    setPageVisibilityMode(savedSettings.pageVisibilityMode || "all_public");
    setAllowedPages(Array.isArray(savedSettings.allowedPages) ? savedSettings.allowedPages : []);
    setShowOnMobile(savedSettings.showOnMobile !== false);
    setShowOnDesktop(savedSettings.showOnDesktop !== false);
  }, [savedSettings]);

  const eligibleCoupons = useMemo(() => {
    const now = Date.now();
    return coupons.filter((c) => isCouponPopupEligible(c, now));
  }, [coupons]);

  const selectedCouponRecord = useMemo(
    () => coupons.find((c) => c.id === couponId) || null,
    [coupons, couponId],
  );

  const selectedEligibilityIssue = useMemo(() => {
    if (!couponId) return null;
    if (!selectedCouponRecord || selectedCouponRecord.deletedAt) {
      return "The previously selected coupon was deleted. Choose an active coupon.";
    }
    if (!selectedCouponRecord.isActive) {
      return `Coupon "${selectedCouponRecord.code}" is currently inactive and will not appear on the storefront.`;
    }
    if (!selectedCouponRecord.showToShoppers) {
      return `Coupon "${selectedCouponRecord.code}" is hidden from shoppers.`;
    }
    if (
      selectedCouponRecord.expiresAt &&
      new Date(selectedCouponRecord.expiresAt).getTime() < Date.now()
    ) {
      return `Coupon "${selectedCouponRecord.code}" has expired and is suppressed on the storefront.`;
    }
    if (
      selectedCouponRecord.usageLimit !== null &&
      selectedCouponRecord.usageLimit > 0 &&
      selectedCouponRecord.usedCount >= selectedCouponRecord.usageLimit
    ) {
      return `Coupon "${selectedCouponRecord.code}" reached its usage limit and is suppressed on the storefront.`;
    }
    return null;
  }, [couponId, selectedCouponRecord]);

  const buildPayload = (overrideEnabled?: boolean) => ({
    isEnabled: overrideEnabled !== undefined ? overrideEnabled : isEnabled,
    couponId: couponId || null,
    heading: heading.trim() || DEFAULT_COUPON_POPUP_SETTINGS.heading,
    subheading: subheading.trim(),
    description: description.trim(),
    discountDisplayText: discountDisplayText.trim() || null,
    copyButtonText: copyButtonText.trim() || "Copy Code",
    successNotificationText: successNotificationText.trim() || "Coupon code copied!",
    imageUrl: imageUrl || null,
    bgColor,
    headingColor,
    descriptionColor,
    buttonColor,
    buttonTextColor,
    couponBoxColor,
    popupPosition,
    showProgressBar,
    delaySeconds: Number(delaySeconds ?? 1),
    displayDurationSeconds: Number(durationSeconds) || 5,
    frequency,
    startsAt: fromDatetimeLocalValue(startsAt),
    expiresAt: fromDatetimeLocalValue(expiresAt),
    pageVisibilityMode,
    allowedPages,
    showOnMobile,
    showOnDesktop,
  });

  const saveMutation = useMutation({
    mutationFn: (overrideEnabled?: boolean) =>
      saveSettingsFn({ data: buildPayload(overrideEnabled) }),
    onSuccess: (updated) => {
      setIsEnabled(Boolean(updated.isEnabled));
      qc.setQueryData(["admin", "coupon-popup-settings"], updated);
      qc.invalidateQueries({ queryKey: ["public", "coupon-popup"] });
      qc.invalidateQueries({ queryKey: ["admin", "coupon-popup-analytics"] });
      toast.success(
        updated.isEnabled
          ? "Coupon popup saved & published live."
          : "Coupon popup settings saved (unpublished).",
      );
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to save coupon popup settings.");
    },
  });

  const resetMutation = useMutation({
    mutationFn: () => resetSettingsFn(),
    onSuccess: (resetData) => {
      qc.setQueryData(["admin", "coupon-popup-settings"], resetData);
      qc.invalidateQueries({ queryKey: ["public", "coupon-popup"] });
      toast.success("Coupon popup settings reset to default.");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to reset settings.");
    },
  });

  const handleImageUpload = async (file: File) => {
    const validation = validateHeroMediaFile(file);
    if (!validation.valid || validation.mediaType !== "image") {
      toast.error(validation.error || "Please upload a valid image file (JPG, PNG, WEBP, SVG).");
      return;
    }
    setUploadingImage(true);
    try {
      const result = await uploadHeroMedia(file);
      setImageUrl(result.mediaUrl);
      toast.success("Promotional popup image uploaded.");
    } catch (err: any) {
      toast.error(err?.message || "Image upload failed.");
    } finally {
      setUploadingImage(false);
    }
  };

  const toggleAllowedPage = (path: string) => {
    setAllowedPages((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path],
    );
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-96 w-full rounded-2xl" />
      </div>
    );
  }

  const derivedDiscountLabel = selectedCouponRecord
    ? selectedCouponRecord.discountType === "percentage"
      ? `${selectedCouponRecord.discountValue}% OFF`
      : `${formatInrAmount(selectedCouponRecord.discountValue)} OFF`
    : "20% OFF";

  const previewDiscountLabel = discountDisplayText.trim() || derivedDiscountLabel;

  const previewCondition = selectedCouponRecord
    ? selectedCouponRecord.minimumOrderValue > 0
      ? `Min. order ${formatInrAmount(selectedCouponRecord.minimumOrderValue)}`
      : selectedCouponRecord.firstOrderOnly
        ? "First orders only"
        : "Valid on all orders"
    : "Select an active coupon to preview live offer terms";

  return (
    <div className="space-y-6">
      {/* Real Popup Analytics Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
            <span>Popup Impressions</span>
            <BarChart3 className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="mt-1.5 text-2xl font-black tracking-tight tabular-nums">
            {analytics?.impressions ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
            <span>Coupon Code Copies</span>
            <BarChart3 className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="mt-1.5 text-2xl font-black tracking-tight tabular-nums">
            {analytics?.copies ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
            <span>Copy Conversion Rate</span>
            <BarChart3 className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-1.5 text-2xl font-black tracking-tight tabular-nums">
            {analytics?.copyConversionRate ?? 0}%
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
            <span>
              Orders Using{" "}
              {analytics?.selectedCouponCode
                ? `(${analytics.selectedCouponCode})`
                : "Selected Code"}
            </span>
            <BarChart3 className="h-4 w-4 text-brand-red" />
          </div>
          <p className="mt-1.5 text-2xl font-black tracking-tight tabular-nums">
            {analytics?.ordersWithSelectedCoupon ?? 0}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Comprehensive Settings Form */}
        <div className="lg:col-span-7 rounded-2xl border border-border bg-card p-6 space-y-6 shadow-sm">
          {/* Header & Publish Switch */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-brand-red/10 text-brand-red shrink-0">
                <Megaphone className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold tracking-tight">Coupon Popup Customizer</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Configure content, colours, schedule, and frequency live without code changes or
                  redeployment.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 rounded-xl border border-border bg-secondary/40 px-3.5 py-2">
              <Switch
                id="popup-enabled-switch"
                checked={isEnabled}
                onCheckedChange={(checked) => setIsEnabled(Boolean(checked))}
              />
              <Label htmlFor="popup-enabled-switch" className="text-xs font-bold cursor-pointer">
                {isEnabled ? "Published" : "Unpublished"}
              </Label>
            </div>
          </div>

          {selectedEligibilityIssue && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-300">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{selectedEligibilityIssue}</span>
            </div>
          )}

          {/* 1. Content Settings */}
          <section className="space-y-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              1. Content Settings
            </h3>

            <div className="space-y-2">
              <Label htmlFor="popup-coupon-select" className="text-xs font-bold">
                Select Existing Coupon *
              </Label>
              <select
                id="popup-coupon-select"
                value={couponId}
                onChange={(e) => setCouponId(e.target.value)}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="">-- Choose an active coupon --</option>
                {eligibleCoupons.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatCouponDropdownLabel(c)}
                  </option>
                ))}
              </select>
              {eligibleCoupons.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  No eligible active public coupons found.{" "}
                  {onSwitchToCoupons && (
                    <button
                      type="button"
                      onClick={onSwitchToCoupons}
                      className="font-semibold text-brand-red underline underline-offset-2"
                    >
                      Create or activate a coupon first
                    </button>
                  )}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="popup-heading-input" className="text-xs font-bold">
                  Popup Heading
                </Label>
                <Input
                  id="popup-heading-input"
                  value={heading}
                  maxLength={120}
                  onChange={(e) => setHeading(e.target.value)}
                  placeholder="UNLOCK EXTRA SAVINGS"
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="popup-subheading-input" className="text-xs font-bold">
                  Popup Subheading
                </Label>
                <Input
                  id="popup-subheading-input"
                  value={subheading}
                  maxLength={80}
                  onChange={(e) => setSubheading(e.target.value)}
                  placeholder="LIMITED TIME DROP"
                  className="rounded-xl"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="popup-description-input" className="text-xs font-bold">
                Offer Description
              </Label>
              <Textarea
                id="popup-description-input"
                value={description}
                maxLength={260}
                rows={2}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Copy this exclusive drop code and apply it at checkout."
                className="rounded-xl resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="popup-discount-text" className="text-xs font-bold">
                  Discount Display Text
                </Label>
                <Input
                  id="popup-discount-text"
                  value={discountDisplayText}
                  maxLength={48}
                  onChange={(e) => setDiscountDisplayText(e.target.value)}
                  placeholder={derivedDiscountLabel}
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="popup-copy-btn-text" className="text-xs font-bold">
                  Copy Button Text
                </Label>
                <Input
                  id="popup-copy-btn-text"
                  value={copyButtonText}
                  maxLength={40}
                  onChange={(e) => setCopyButtonText(e.target.value)}
                  placeholder="Copy Code"
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="popup-success-text" className="text-xs font-bold">
                  Success Notification Text
                </Label>
                <Input
                  id="popup-success-text"
                  value={successNotificationText}
                  maxLength={140}
                  onChange={(e) => setSuccessNotificationText(e.target.value)}
                  placeholder="Coupon code copied!"
                  className="rounded-xl"
                />
              </div>
            </div>

            {/* Optional Promo Image Upload */}
            <div className="space-y-2">
              <Label className="text-xs font-bold">Optional Promotional Image</Label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleImageUpload(file);
                    e.target.value = "";
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={uploadingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-xl gap-1.5"
                >
                  <ImagePlus className="h-4 w-4" />
                  {uploadingImage ? "Uploading…" : imageUrl ? "Change Image" : "Upload Image"}
                </Button>
                {imageUrl && (
                  <>
                    <span className="max-w-[200px] truncate text-xs text-muted-foreground">
                      {imageUrl}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setImageUrl(null)}
                      className="text-destructive hover:text-destructive gap-1 rounded-xl"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </Button>
                  </>
                )}
              </div>
            </div>
          </section>

          {/* 2. Appearance Settings */}
          <section className="space-y-4 border-t border-border pt-5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              2. Appearance Settings
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                { label: "Background Colour", value: bgColor, set: setBgColor },
                { label: "Heading Colour", value: headingColor, set: setHeadingColor },
                { label: "Description Colour", value: descriptionColor, set: setDescriptionColor },
                { label: "Button Colour", value: buttonColor, set: setButtonColor },
                { label: "Button Text Colour", value: buttonTextColor, set: setButtonTextColor },
                { label: "Coupon Box Colour", value: couponBoxColor, set: setCouponBoxColor },
              ].map((item) => (
                <div key={item.label} className="space-y-1.5">
                  <Label className="text-[11px] font-semibold">{item.label}</Label>
                  <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-2.5 py-1.5">
                    <input
                      type="color"
                      value={item.value}
                      onChange={(e) => item.set(e.target.value)}
                      className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <input
                      type="text"
                      value={item.value}
                      onChange={(e) => item.set(e.target.value)}
                      className="w-full bg-transparent font-mono text-xs uppercase focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="space-y-1.5">
                <Label htmlFor="popup-position-select" className="text-xs font-bold">
                  Popup Position
                </Label>
                <select
                  id="popup-position-select"
                  value={popupPosition}
                  onChange={(e) => setPopupPosition(e.target.value as PopupPosition)}
                  className="w-full h-10 rounded-xl border border-border bg-background px-3 text-sm"
                >
                  <option value="bottom-right">Bottom Right</option>
                  <option value="bottom-left">Bottom Left</option>
                  <option value="bottom-center">Bottom Center</option>
                  <option value="top-right">Top Right</option>
                  <option value="center">Center Overlay</option>
                </select>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5 mt-4 sm:mt-5">
                <Label
                  htmlFor="popup-progress-switch"
                  className="text-xs font-semibold cursor-pointer"
                >
                  Countdown Progress Bar
                </Label>
                <Switch
                  id="popup-progress-switch"
                  checked={showProgressBar}
                  onCheckedChange={(v) => setShowProgressBar(Boolean(v))}
                />
              </div>
            </div>
          </section>

          {/* 3. Display Settings */}
          <section className="space-y-4 border-t border-border pt-5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              3. Display Settings
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="popup-delay-input" className="text-xs font-bold">
                  Delay Before Show (s)
                </Label>
                <Input
                  id="popup-delay-input"
                  type="number"
                  min={0}
                  max={30}
                  value={delaySeconds}
                  onChange={(e) => setDelaySeconds(Number(e.target.value))}
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="popup-duration-input" className="text-xs font-bold">
                  Visible Duration (s)
                </Label>
                <Input
                  id="popup-duration-input"
                  type="number"
                  min={2}
                  max={30}
                  value={durationSeconds}
                  onChange={(e) => setDurationSeconds(Number(e.target.value))}
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="popup-frequency-select" className="text-xs font-bold">
                  Display Frequency
                </Label>
                <select
                  id="popup-frequency-select"
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as PopupFrequency)}
                  className="w-full h-10 rounded-xl border border-border bg-background px-3 text-sm"
                >
                  <option value="once_per_session">Once per session</option>
                  <option value="every_visit">Every visit</option>
                  <option value="once_per_day">Once per day</option>
                  <option value="once_per_visitor">Once per visitor</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="popup-start-date" className="text-xs font-bold">
                  Campaign Start Date (Optional)
                </Label>
                <Input
                  id="popup-start-date"
                  type="datetime-local"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="popup-end-date" className="text-xs font-bold">
                  Campaign End Date (Optional)
                </Label>
                <Input
                  id="popup-end-date"
                  type="datetime-local"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="rounded-xl"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <Label className="text-xs font-bold">Page Visibility</Label>
              <div className="flex flex-wrap gap-2">
                {(["all_public", "specific_pages"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPageVisibilityMode(mode)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      pageVisibilityMode === mode
                        ? "border-black bg-black text-white"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {mode === "all_public" ? "All Public Storefront Pages" : "Specific Pages Only"}
                  </button>
                ))}
              </div>
              {pageVisibilityMode === "specific_pages" && (
                <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-muted/20 p-3">
                  {PUBLIC_PAGE_PRESETS.map((p) => {
                    const active = allowedPages.includes(p.path);
                    return (
                      <button
                        key={p.path}
                        type="button"
                        onClick={() => toggleAllowedPage(p.path)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                          active
                            ? "border-brand-red bg-brand-red/10 text-brand-red"
                            : "border-border bg-background text-muted-foreground"
                        }`}
                      >
                        {p.label} ({p.path})
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5">
                <Label
                  htmlFor="popup-show-desktop"
                  className="text-xs font-semibold cursor-pointer"
                >
                  Show on Desktop
                </Label>
                <Switch
                  id="popup-show-desktop"
                  checked={showOnDesktop}
                  onCheckedChange={(v) => setShowOnDesktop(Boolean(v))}
                />
              </div>
              <div className="flex items-center justify-between rounded-xl border border-border px-3.5 py-2.5">
                <Label htmlFor="popup-show-mobile" className="text-xs font-semibold cursor-pointer">
                  Show on Mobile
                </Label>
                <Switch
                  id="popup-show-mobile"
                  checked={showOnMobile}
                  onCheckedChange={(v) => setShowOnMobile(Boolean(v))}
                />
              </div>
            </div>
          </section>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={resetMutation.isPending}
              onClick={() => resetMutation.mutate()}
              className="rounded-xl gap-1.5"
            >
              <RotateCcw className="h-4 w-4" />
              Reset to Default
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={saveMutation.isPending}
                onClick={() => saveMutation.mutate(!isEnabled)}
                className="rounded-xl font-semibold"
              >
                {isEnabled ? "Unpublish" : "Publish Now"}
              </Button>
              <Button
                type="button"
                onClick={() => saveMutation.mutate(undefined)}
                disabled={saveMutation.isPending}
                className="rounded-xl gap-2 font-semibold"
              >
                <Save className="h-4 w-4" />
                {saveMutation.isPending ? "Saving…" : "Save Changes"}
              </Button>
            </div>
          </div>

          {savedSettings?.updatedAt && (
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              <span>
                Last updated {new Date(savedSettings.updatedAt).toLocaleString("en-IN")}
                {savedSettings.updatedBy ? ` by ${savedSettings.updatedBy}` : ""}
              </span>
            </div>
          )}
        </div>

        {/* Right: Live Storefront Desktop / Mobile Preview */}
        <div className="lg:col-span-5 lg:sticky lg:top-20 rounded-2xl border border-border bg-secondary/20 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <Eye className="h-4 w-4" />
              Live Preview
            </div>

            <div className="flex items-center gap-1.5">
              <div className="inline-flex rounded-lg border border-border bg-background p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewDevice("desktop")}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold ${
                    previewDevice === "desktop"
                      ? "bg-black text-white"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Laptop className="h-3 w-3" /> Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice("mobile")}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold ${
                    previewDevice === "mobile"
                      ? "bg-black text-white"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Smartphone className="h-3 w-3" /> Mobile
                </button>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 rounded-lg gap-1 text-xs"
                onClick={() => setPreviewProgressKey((k) => k + 1)}
              >
                <RotateCcw className="h-3 w-3" />
                Replay
              </Button>
            </div>
          </div>

          <div className="flex justify-center rounded-xl border border-dashed border-border bg-neutral-100 p-4">
            <div
              className={
                previewDevice === "mobile" ? "w-full max-w-[330px]" : "w-full max-w-[385px]"
              }
            >
              <CouponPopupCard
                isPreview
                heading={heading.trim() || DEFAULT_COUPON_POPUP_SETTINGS.heading}
                subheading={subheading.trim()}
                description={description.trim()}
                code={selectedCouponRecord?.code || "SELECTCOUPON"}
                discountLabel={previewDiscountLabel}
                conditionText={previewCondition}
                copyButtonText={copyButtonText}
                imageUrl={imageUrl}
                bgColor={bgColor}
                headingColor={headingColor}
                descriptionColor={descriptionColor}
                buttonColor={buttonColor}
                buttonTextColor={buttonTextColor}
                couponBoxColor={couponBoxColor}
                showProgressBar={showProgressBar}
                displayDurationSeconds={Number(durationSeconds) || 5}
                progressKey={previewProgressKey}
                onCopy={() =>
                  toast.info(`Preview: "${successNotificationText}" toast & instant dismiss.`)
                }
                onClose={() => toast.info("Preview: X closes the popup cleanly.")}
              />
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Checkout, payment, auth, and admin routes are always excluded. Changes save directly to
            D1/Postgres and update live storefront traffic immediately.
          </p>
        </div>
      </div>
    </div>
  );
}
