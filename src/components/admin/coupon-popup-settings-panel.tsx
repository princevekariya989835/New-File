import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Eye, Megaphone, RotateCcw, Save } from "lucide-react";
import {
  adminGetCouponPopupSettings,
  adminSaveCouponPopupSettings,
  DEFAULT_COUPON_POPUP_SETTINGS,
  type CouponRecord,
} from "@/lib/coupons.functions";
import { formatInrAmount } from "@/lib/coupon-engine";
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
  const minText =
    c.minimumOrderValue > 0 ? ` · Min ${formatInrAmount(c.minimumOrderValue)}` : "";
  return `${c.code} — ${disc}${minText} (${c.name})`;
}

export function CouponPopupSettingsPanel({
  coupons,
  onSwitchToCoupons,
}: CouponPopupSettingsPanelProps) {
  const qc = useQueryClient();
  const getSettingsFn = useServerFn(adminGetCouponPopupSettings);
  const saveSettingsFn = useServerFn(adminSaveCouponPopupSettings);

  const { data: savedSettings, isLoading } = useQuery({
    queryKey: ["admin", "coupon-popup-settings"],
    queryFn: () => getSettingsFn(),
  });

  const [isEnabled, setIsEnabled] = useState(false);
  const [couponId, setCouponId] = useState<string>("");
  const [heading, setHeading] = useState(DEFAULT_COUPON_POPUP_SETTINGS.heading);
  const [description, setDescription] = useState(DEFAULT_COUPON_POPUP_SETTINGS.description);
  const [durationSeconds, setDurationSeconds] = useState<number>(5);
  const [previewProgressKey, setPreviewProgressKey] = useState(1);

  useEffect(() => {
    if (!savedSettings) return;
    setIsEnabled(Boolean(savedSettings.isEnabled));
    setCouponId(savedSettings.couponId || "");
    setHeading(savedSettings.heading || DEFAULT_COUPON_POPUP_SETTINGS.heading);
    setDescription(savedSettings.description ?? DEFAULT_COUPON_POPUP_SETTINGS.description);
    setDurationSeconds(savedSettings.displayDurationSeconds || 5);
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

  const saveMutation = useMutation({
    mutationFn: () =>
      saveSettingsFn({
        data: {
          isEnabled,
          couponId: couponId || null,
          heading: heading.trim() || DEFAULT_COUPON_POPUP_SETTINGS.heading,
          description: description.trim(),
          displayDurationSeconds: Number(durationSeconds) || 5,
        },
      }),
    onSuccess: (updated) => {
      qc.setQueryData(["admin", "coupon-popup-settings"], updated);
      qc.invalidateQueries({ queryKey: ["public", "coupon-popup"] });
      toast.success(
        updated.isEnabled
          ? "Automatic coupon popup published to storefront."
          : "Coupon popup settings saved (currently disabled).",
      );
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to save coupon popup settings.");
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  const previewDiscountLabel = selectedCouponRecord
    ? selectedCouponRecord.discountType === "percentage"
      ? `${selectedCouponRecord.discountValue}% OFF`
      : `${formatInrAmount(selectedCouponRecord.discountValue)} OFF`
    : "20% OFF";

  const previewCondition = selectedCouponRecord
    ? selectedCouponRecord.minimumOrderValue > 0
      ? `Min. order ${formatInrAmount(selectedCouponRecord.minimumOrderValue)}`
      : selectedCouponRecord.firstOrderOnly
        ? "First orders only"
        : "Valid on all orders"
    : "Select an active coupon to preview live offer terms";

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Popup Configuration Form */}
        <div className="lg:col-span-7 rounded-2xl border border-border bg-card p-6 space-y-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-brand-red/10 text-brand-red shrink-0">
                <Megaphone className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold tracking-tight">Coupon Popup Settings</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Automatically showcase one active promotional code once per session when shoppers visit the storefront. Excluded on checkout, payment, and admin pages.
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
                {isEnabled ? "Popup Active" : "Disabled"}
              </Label>
            </div>
          </div>

          {selectedEligibilityIssue && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-300">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{selectedEligibilityIssue}</span>
            </div>
          )}

          {/* Select Active Coupon */}
          <div className="space-y-2">
            <Label htmlFor="popup-coupon-select" className="text-xs font-bold uppercase tracking-wider">
              Select Active Coupon *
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

          {/* Heading */}
          <div className="space-y-2">
            <Label htmlFor="popup-heading-input" className="text-xs font-bold uppercase tracking-wider">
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

          {/* Description */}
          <div className="space-y-2">
            <Label htmlFor="popup-description-input" className="text-xs font-bold uppercase tracking-wider">
              Popup Description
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

          {/* Display Duration */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div className="space-y-2">
              <Label htmlFor="popup-duration-input" className="text-xs font-bold uppercase tracking-wider">
                Display Duration (Seconds)
              </Label>
              <Input
                id="popup-duration-input"
                type="number"
                min={2}
                max={30}
                step={1}
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(Number(e.target.value))}
                className="rounded-xl"
              />
              <p className="text-[11px] text-muted-foreground">
                Default: 5 seconds. Auto-dismisses when countdown ends or earlier if closed/copied.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                onClick={() => saveMutation.mutate()}
                disabled={saveMutation.isPending}
                className="w-full sm:w-auto rounded-xl gap-2 font-semibold"
              >
                <Save className="h-4 w-4" />
                {saveMutation.isPending ? "Saving…" : "Save Popup Settings"}
              </Button>
            </div>
          </div>

          {savedSettings?.updatedAt && (
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground border-t border-border pt-3">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              <span>
                Last updated {new Date(savedSettings.updatedAt).toLocaleString("en-IN")}
                {savedSettings.updatedBy ? ` by ${savedSettings.updatedBy}` : ""}
              </span>
            </div>
          )}
        </div>

        {/* Right: Live Storefront Preview */}
        <div className="lg:col-span-5 rounded-2xl border border-border bg-secondary/20 p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <Eye className="h-4 w-4" />
              Live Storefront Preview
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-lg gap-1.5 text-xs"
              onClick={() => setPreviewProgressKey((k) => k + 1)}
            >
              <RotateCcw className="h-3 w-3" />
              Replay {Math.max(2, Math.min(30, durationSeconds || 5))}s Timer
            </Button>
          </div>

          <div className="rounded-xl border border-dashed border-border bg-neutral-100 p-4 sm:p-5">
            <CouponPopupCard
              isPreview
              heading={heading.trim() || DEFAULT_COUPON_POPUP_SETTINGS.heading}
              description={description.trim()}
              code={selectedCouponRecord?.code || "SELECTCOUPON"}
              discountLabel={previewDiscountLabel}
              conditionText={previewCondition}
              displayDurationSeconds={Number(durationSeconds) || 5}
              progressKey={previewProgressKey}
              onCopy={() => toast.info("Preview mode: shoppers copy and close immediately.")}
              onClose={() => toast.info("Preview mode: X closes the popup cleanly.")}
            />
          </div>

          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Shoppers see this popup once per browsing session on storefront pages after load. Copying immediately dismisses the card and copies the code to clipboard.
          </p>
        </div>
      </div>
    </div>
  );
}
