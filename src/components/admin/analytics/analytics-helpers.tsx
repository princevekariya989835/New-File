import { useEffect, useRef, useState } from "react";
import { AlertTriangle, BarChart3, ShieldAlert } from "lucide-react";

export function formatInr(amount: number): string {
  const n = Number(amount || 0);
  const safe = Number.isFinite(n) ? n : 0;
  const hasDecimals = Math.abs(safe - Math.round(safe)) >= 0.005;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(safe);
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(Number(seconds || 0)));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const mRem = m % 60;
  return `${h}h ${mRem}m`;
}

export function formatIstTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

export function formatIstClockOnly(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "Unavailable";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AnimatedCounter({
  value,
  formatter = (v: number) => Math.round(v).toLocaleString("en-IN"),
}: {
  value: number;
  formatter?: (val: number) => string;
}) {
  const [display, setDisplay] = useState<number>(value);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    const start = prevRef.current;
    const end = Number.isFinite(value) ? value : 0;
    prevRef.current = end;

    if (typeof window === "undefined") {
      setDisplay(end);
      return;
    }

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reducedMotion || Math.abs(end - start) < 0.01) {
      setDisplay(end);
      return;
    }

    const duration = 420;
    const startedAt = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(start + (end - start) * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplay(end);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value]);

  return <span>{formatter(display)}</span>;
}

export function AnalyticsUnavailableCard({
  errorCode,
  errorMessage,
  onOpenSettingsTab,
}: {
  errorCode?: string;
  errorMessage?: string;
  onOpenSettingsTab?: () => void;
}) {
  const isDisabled = errorCode === "ANALYTICS_DISABLED" || errorCode === "ANALYTICS_UNCONFIGURED";
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-xs space-y-3">
      <div className="flex items-start gap-3">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
            isDisabled ? "bg-amber-50 text-amber-600" : "bg-red-50 text-red-600"
          }`}
        >
          {isDisabled ? <ShieldAlert className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
        </div>
        <div className="space-y-1 flex-1 min-w-0">
          <h3 className="text-sm font-bold text-zinc-950">
            {isDisabled
              ? "Visitor Analytics Tracking Currently Disabled"
              : "Analytics Worker Unavailable"}
          </h3>
          <p className="text-xs text-zinc-600 leading-relaxed">
            {errorMessage ||
              "Unable to reach the isolated Account 2 Analytics Worker right now. Customer shopping, checkout, and payments continue unaffected."}
          </p>
          {errorCode && (
            <p className="text-[11px] font-mono text-zinc-500">Status code: {errorCode}</p>
          )}
        </div>
        {onOpenSettingsTab && (
          <button
            type="button"
            onClick={onOpenSettingsTab}
            className="shrink-0 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-900 hover:bg-zinc-50 transition-colors cursor-pointer"
          >
            Check Storage &amp; Settings
          </button>
        )}
      </div>
    </div>
  );
}

export function EmptyAnalyticsState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center">
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-zinc-100 text-zinc-500">
        <BarChart3 className="h-5 w-5" />
      </div>
      <h3 className="mt-3 text-sm font-bold text-zinc-950">{title}</h3>
      <p className="mt-1 text-xs text-zinc-500 max-w-md mx-auto">{description}</p>
    </div>
  );
}
