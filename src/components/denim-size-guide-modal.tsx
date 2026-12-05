import { useState } from "react";
import { Ruler } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const DENIM_MEASUREMENTS = [
  { waist: "28", waistIn: 28, hipIn: 39, thighIn: 25, inseamIn: 30, outseamIn: 41, openingIn: 17.5 },
  { waist: "30", waistIn: 30, hipIn: 41, thighIn: 26, inseamIn: 30, outseamIn: 41.5, openingIn: 18 },
  { waist: "32", waistIn: 32, hipIn: 43, thighIn: 27, inseamIn: 30.5, outseamIn: 42, openingIn: 18.5 },
  { waist: "34", waistIn: 34, hipIn: 45, thighIn: 28, inseamIn: 31, outseamIn: 42.5, openingIn: 19 },
  { waist: "36", waistIn: 36, hipIn: 47, thighIn: 29, inseamIn: 31.5, outseamIn: 43, openingIn: 19.5 },
];

interface DenimSizeGuideModalProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  showTrigger?: boolean;
  triggerClassName?: string;
}

export function DenimSizeGuideModal({
  open: controlledOpen,
  onOpenChange,
  showTrigger = true,
  triggerClassName,
}: DenimSizeGuideModalProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [unit, setUnit] = useState<"in" | "cm">("in");

  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = isControlled ? onOpenChange || (() => {}) : setInternalOpen;

  const fmt = (inches: number) =>
    unit === "in" ? `${inches}"` : `${(inches * 2.54).toFixed(1)} cm`;

  return (
    <>
      {showTrigger && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={
            triggerClassName ||
            "inline-flex items-center gap-2 border border-[#111111]/20 bg-white px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#111111] hover:border-[#111111] hover:bg-zinc-50 transition-colors cursor-pointer"
          }
        >
          <Ruler className="h-3.5 w-3.5 text-[#ED171F]" />
          Denim Waist &amp; Inseam Guide
        </button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl bg-white p-0 overflow-hidden border border-zinc-200 rounded-2xl">
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-zinc-100 bg-zinc-50/70">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <DialogTitle className="text-lg font-black uppercase tracking-tight text-[#111111]">
                  Denim Waist &amp; Inseam Size Guide
                </DialogTitle>
                <DialogDescription className="text-xs text-zinc-500 mt-0.5">
                  Relaxed streetwear silhouette measurements across all RIOTOUS denim fits.
                </DialogDescription>
              </div>
              <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setUnit("in")}
                  className={`px-3 py-1 text-[11px] font-bold uppercase rounded-md transition-colors cursor-pointer ${
                    unit === "in" ? "bg-[#111111] text-white" : "text-zinc-600 hover:text-black"
                  }`}
                >
                  Inches
                </button>
                <button
                  type="button"
                  onClick={() => setUnit("cm")}
                  className={`px-3 py-1 text-[11px] font-bold uppercase rounded-md transition-colors cursor-pointer ${
                    unit === "cm" ? "bg-[#111111] text-white" : "text-zinc-600 hover:text-black"
                  }`}
                >
                  CM
                </button>
              </div>
            </div>
          </DialogHeader>

          <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
            <div className="overflow-x-auto rounded-xl border border-zinc-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#111111] text-white uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-4 py-3 font-bold">Tag Waist</th>
                    <th className="px-4 py-3 font-bold">Actual Waist</th>
                    <th className="px-4 py-3 font-bold">Hip</th>
                    <th className="px-4 py-3 font-bold">Thigh</th>
                    <th className="px-4 py-3 font-bold">Inseam</th>
                    <th className="px-4 py-3 font-bold">Outseam</th>
                    <th className="px-4 py-3 font-bold">Leg Opening</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 bg-white">
                  {DENIM_MEASUREMENTS.map((row) => (
                    <tr key={row.waist} className="hover:bg-zinc-50 transition-colors">
                      <td className="px-4 py-3 font-black text-[#ED171F]">W{row.waist}</td>
                      <td className="px-4 py-3 font-semibold text-zinc-900">{fmt(row.waistIn)}</td>
                      <td className="px-4 py-3 text-zinc-700">{fmt(row.hipIn)}</td>
                      <td className="px-4 py-3 text-zinc-700">{fmt(row.thighIn)}</td>
                      <td className="px-4 py-3 font-medium text-zinc-900">{fmt(row.inseamIn)}</td>
                      <td className="px-4 py-3 text-zinc-700">{fmt(row.outseamIn)}</td>
                      <td className="px-4 py-3 text-zinc-700">{fmt(row.openingIn)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 text-xs text-zinc-600 bg-zinc-50 border border-zinc-200/80 rounded-xl p-4">
              <div>
                <p className="font-bold uppercase tracking-wider text-[#111111] mb-1">
                  Fit Breakdown
                </p>
                <ul className="space-y-1 leading-relaxed">
                  <li>
                    <strong>Baggy / Wide-Leg:</strong> Relaxed hip &amp; wide stacked hem drape.
                  </li>
                  <li>
                    <strong>Cargo:</strong> Boxy utility pockets with relaxed straight leg.
                  </li>
                  <li>
                    <strong>Straight / Distressed:</strong> Classic vintage cut with raw character.
                  </li>
                </ul>
              </div>
              <div>
                <p className="font-bold uppercase tracking-wider text-[#111111] mb-1">
                  How To Measure
                </p>
                <p className="leading-relaxed">
                  Measure flat across the top waistband of your best-fitting jeans and multiply by
                  2 for waist. Take your true waist size for an intended relaxed streetwear drape;
                  size down one for a cleaner high-waisted sit.
                </p>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
