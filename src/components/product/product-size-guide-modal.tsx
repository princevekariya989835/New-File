import React, { useState } from "react";
import { Ruler, Sparkles, HelpCircle } from "lucide-react";
import { STANDARD_TEE_SIZE_CHART, type GarmentMeasurement } from "@/lib/catalog";
import { GarmentSizeChartTable } from "@/components/product/garment-size-chart-table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ProductSizeGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  measurements?: GarmentMeasurement[];
  productTitle?: string;
}

export function ProductSizeGuideModal({
  isOpen,
  onClose,
  measurements,
  productTitle = "Product",
}: ProductSizeGuideModalProps) {
  const [unit, setUnit] = useState<"in" | "cm">("in");

  const rows = measurements && measurements.length > 0 ? measurements : STANDARD_TEE_SIZE_CHART;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6">
        <DialogHeader className="space-y-1">
          <div className="flex items-center gap-2 text-brand-red text-xs font-bold uppercase tracking-wider">
            <Ruler className="h-4 w-4" />
            <span>Garment Measurements</span>
          </div>
          <DialogTitle className="text-xl sm:text-2xl font-extrabold tracking-tight">
            Size & Fit Guide
          </DialogTitle>
          <p className="text-xs text-muted-foreground">
            {productTitle ? `${productTitle} - ` : ""}Garment sizing chart. All measurements are measured flat.
          </p>
        </DialogHeader>

        {/* Unit Selector Toggle */}
        <div className="mt-4 flex items-center justify-between border-b border-border pb-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Unit of Measurement
          </span>
          <div className="flex rounded-lg border border-border bg-secondary/40 p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setUnit("in")}
              className={`rounded-md px-3 py-1 transition-all cursor-pointer ${
                unit === "in"
                  ? "bg-foreground text-background shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Inches (in)
            </button>
            <button
              type="button"
              onClick={() => setUnit("cm")}
              className={`rounded-md px-3 py-1 transition-all cursor-pointer ${
                unit === "cm"
                  ? "bg-foreground text-background shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Centimeters (cm)
            </button>
          </div>
        </div>

        {/* Dynamic Size Chart Table */}
        <GarmentSizeChartTable measurements={rows} unit={unit} className="mt-3" />

        {/* How to Measure & Fit Recommendation */}
        <div className="mt-5 space-y-3.5">
          <div className="rounded-xl border border-border/70 bg-secondary/30 p-3.5 text-xs">
            <h4 className="font-bold text-foreground mb-1.5 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-brand-red" />
              Streetwear Fit Recommendation
            </h4>
            <p className="text-muted-foreground leading-relaxed">
              RIOTOUS garments feature an authentic boxy drop-shoulder streetwear drape. Order your standard size for the intended relaxed streetwear aesthetic. If you prefer a regular tailored fit, consider sizing down one size.
            </p>
          </div>

          <div className="space-y-1.5 text-xs text-muted-foreground">
            <div className="flex items-center gap-1.5 font-bold text-foreground">
              <HelpCircle className="h-3.5 w-3.5 text-muted-foreground" />
              <span>How to Measure</span>
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 pl-1">
              <li className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-red" />
                <span><strong>Chest:</strong> Measured full circumference across the chest armpit to armpit.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-red" />
                <span><strong>Length:</strong> From highest shoulder seam down to bottom hem.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-red" />
                <span><strong>Shoulder:</strong> Point-to-point across back shoulder seam.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-red" />
                <span><strong>Sleeve Length:</strong> From shoulder drop seam to sleeve opening.</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-foreground px-4 py-2 text-xs font-semibold text-background hover:opacity-90 transition-opacity cursor-pointer"
          >
            Close Guide
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
