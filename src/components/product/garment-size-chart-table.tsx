import React, { useId } from "react";
import { STANDARD_TEE_SIZE_CHART, type GarmentMeasurement } from "@/lib/catalog";

interface GarmentSizeChartTableProps {
  measurements?: GarmentMeasurement[];
  unit?: "in" | "cm";
  className?: string;
}

interface MetricRowConfig {
  key: string;
  label: string;
  icon: React.ReactNode;
  getValue: (row: GarmentMeasurement) => string | number | undefined;
}

const METRIC_ICONS = {
  chest: (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0 text-[#111111]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7.5 4.5 4 6.5 2.5 10.5 5.5 11.5V19.5H18.5V11.5L21.5 10.5L20 6.5L16.5 4.5C15.5 6 14 6.8 12 6.8C10 6.8 8.5 6 7.5 4.5Z" />
      <path d="M6.5 12H17.5" strokeDasharray="1.5 1.5" />
    </svg>
  ),
  length: (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0 text-[#111111]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 4.5H17" />
      <path d="M7 19.5H17" />
      <path d="M12 6.5V17.5" />
      <path d="M9.5 9 12 6.5 14.5 9" />
      <path d="M9.5 15 12 17.5 14.5 15" />
    </svg>
  ),
  shoulder: (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0 text-[#111111]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7.5 5 4 7 2.5 11 5.5 12V19.5H18.5V12L21.5 11L20 7L16.5 5C15.5 6.4 14 7.1 12 7.1C10 7.1 8.5 6.4 7.5 5Z" />
      <path d="M4.2 6.7 7.5 4.8" strokeWidth="2.1" />
      <path d="M16.5 4.8 19.8 6.7" strokeWidth="2.1" />
    </svg>
  ),
  sleeve: (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0 text-[#111111]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7.5 4.5 4 6.5 2.5 10.5 5.5 11.5V19.5H18.5V11.5L21.5 10.5L20 6.5L16.5 4.5C15.5 6 14 6.8 12 6.8C10 6.8 8.5 6 7.5 4.5Z" />
      <path d="M16.8 5.2 21.4 10.1" strokeWidth="2.1" />
    </svg>
  ),
};

function formatMeasurement(val: string | number | undefined, unit: "in" | "cm"): string {
  if (val == null || val === "") return "—";
  const num = typeof val === "string" ? parseFloat(val) : val;
  if (Number.isNaN(num)) return String(val);
  if (unit === "cm") {
    return (num * 2.54).toFixed(1);
  }
  return String(num);
}

/**
 * Shared responsive size chart matching RIOTOUS's XS–XXL measurement layout
 * (horizontal size columns, sticky monochrome metric headers on narrow screens).
 */
export function GarmentSizeChartTable({
  measurements,
  unit = "in",
  className = "",
}: GarmentSizeChartTableProps) {
  const titleId = useId();
  const rows = measurements && measurements.length > 0 ? measurements : STANDARD_TEE_SIZE_CHART;
  const hasToFitChest = rows.some((r) => r.toFitChest != null && String(r.toFitChest).trim() !== "");

  const metrics: MetricRowConfig[] = [
    { key: "chest", label: "Chest", icon: METRIC_ICONS.chest, getValue: (r) => r.chest },
    { key: "length", label: "Length", icon: METRIC_ICONS.length, getValue: (r) => r.length },
    { key: "shoulder", label: "Shoulder", icon: METRIC_ICONS.shoulder, getValue: (r) => r.shoulder },
    { key: "sleeve", label: "Sleeve Length", icon: METRIC_ICONS.sleeve, getValue: (r) => r.sleeve },
    ...(hasToFitChest
      ? [
          {
            key: "toFitChest",
            label: "To Fit Chest",
            icon: METRIC_ICONS.chest,
            getValue: (r: GarmentMeasurement) => r.toFitChest,
          },
        ]
      : []),
  ];

  const unitHeading = unit === "cm" ? "SIZE CHART (IN CM)" : "SIZE CHART (IN INCHES)";

  return (
    <div
      className={`overflow-hidden rounded-xl border border-zinc-400 bg-white shadow-xs ${className}`}
    >
      <div
        id={titleId}
        className="border-b border-zinc-700 bg-[#141414] px-4 py-2.5 text-center text-xs sm:text-sm font-black uppercase tracking-widest text-white"
      >
        {unitHeading}
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby={titleId}
        className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-brand-red focus-visible:-outline-offset-2"
      >
        <table className="w-full border-collapse text-xs sm:text-sm">
          <caption className="sr-only">
            {unitHeading} across sizes {rows.map((r) => r.size).join(", ")}
          </caption>
          <thead>
            <tr className="border-b border-zinc-600 bg-[#141414] text-white">
              <th
                scope="col"
                className="sticky left-0 z-20 min-w-[140px] sm:min-w-[164px] border-r border-zinc-700 bg-[#141414] px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wider text-zinc-400"
              >
                <span className="sr-only">Measurement</span>
              </th>
              {rows.map((row, idx) => (
                <th
                  key={row.size || idx}
                  scope="col"
                  className="min-w-[56px] border-r last:border-r-0 border-zinc-700 px-3 py-2.5 text-center text-xs sm:text-sm font-extrabold uppercase tracking-wider whitespace-nowrap"
                >
                  {row.size}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metrics.map((metric) => (
              <tr key={metric.key} className="group border-b last:border-b-0 border-zinc-300">
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-r border-zinc-400 bg-[#D4D4D4] group-hover:bg-[#C9C9C9] px-3 py-2.5 sm:px-3.5 text-left text-[11px] sm:text-xs font-extrabold uppercase tracking-wide text-[#111111] whitespace-nowrap transition-colors"
                >
                  <span className="inline-flex items-center gap-2.5">
                    {metric.icon}
                    <span>{metric.label}</span>
                  </span>
                </th>
                {rows.map((row, colIdx) => (
                  <td
                    key={`${metric.key}-${row.size || colIdx}`}
                    className="border-r last:border-r-0 border-zinc-300 bg-[#F5F5F5] group-hover:bg-[#EBEBEB] px-3 py-2.5 text-center text-xs sm:text-sm font-medium text-[#111111] tabular-nums whitespace-nowrap transition-colors"
                  >
                    {formatMeasurement(metric.getValue(row), unit)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
