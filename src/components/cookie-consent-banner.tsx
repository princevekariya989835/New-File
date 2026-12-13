import { useState, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { ShieldCheck, Cookie as CookieIcon, X, SlidersHorizontal, Check } from "lucide-react";
import { getCookie, removeSecureCookie, setSecureCookie } from "@/lib/cookie";

export const CONSENT_COOKIE_KEY = "riotous_cookie_consent";
const ONE_YEAR_SEC = 365 * 24 * 60 * 60;

export function withdrawAnalyticsConsentClient(): void {
  setSecureCookie(CONSENT_COOKIE_KEY, "essential", { maxAge: ONE_YEAR_SEC });
  removeSecureCookie("riotous_vid");
  removeSecureCookie("riotous_sid");
  if (typeof window !== "undefined") {
    try {
      sessionStorage.removeItem("riotous_vid_cache");
      sessionStorage.removeItem("riotous_sid_cache");
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new Event("cookie_consent_withdrawn"));
    fetch("/api/analytics/privacy", { method: "POST", credentials: "same-origin" }).catch(() => {});
  }
}

export function grantAnalyticsConsentClient(): void {
  setSecureCookie(CONSENT_COOKIE_KEY, "all", { maxAge: ONE_YEAR_SEC });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("cookie_consent_accepted"));
    if (typeof (window as any).__triggerAnalyticsConsent === "function") {
      (window as any).__triggerAnalyticsConsent();
    }
  }
}

export function CookieConsentBanner() {
  const [isVisible, setIsVisible] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(true);

  useEffect(() => {
    const consent = getCookie(CONSENT_COOKIE_KEY);
    if (!consent) {
      const timer = setTimeout(() => {
        setIsVisible(true);
      }, 1000);
      return () => clearTimeout(timer);
    } else {
      setAnalyticsEnabled(consent === "all");
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOpenPreferences = () => {
      const cur = getCookie(CONSENT_COOKIE_KEY);
      setAnalyticsEnabled(cur === "all");
      setShowPreferences(true);
      setIsVisible(true);
    };
    window.addEventListener("open_cookie_preferences", handleOpenPreferences);
    return () => window.removeEventListener("open_cookie_preferences", handleOpenPreferences);
  }, []);

  const handleAcceptAnalytics = () => {
    setAnalyticsEnabled(true);
    grantAnalyticsConsentClient();
    setShowPreferences(false);
    setIsVisible(false);
  };

  const handleRejectAnalytics = () => {
    setAnalyticsEnabled(false);
    withdrawAnalyticsConsentClient();
    setShowPreferences(false);
    setIsVisible(false);
  };

  const handleSavePreferences = () => {
    if (analyticsEnabled) {
      handleAcceptAnalytics();
    } else {
      handleRejectAnalytics();
    }
  };

  if (!isVisible) return null;

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Privacy and analytics preferences"
      className="fixed bottom-4 left-4 right-4 md:left-auto md:right-6 md:max-w-md z-50 animate-in fade-in slide-in-from-bottom-5 duration-300"
    >
      <div className="rounded-2xl border border-border/80 bg-background/95 p-5 shadow-2xl backdrop-blur-xl transition-all">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 text-foreground">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <CookieIcon className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-bold tracking-tight">Privacy &amp; Analytics</h3>
          </div>
          <button
            type="button"
            onClick={handleRejectAnalytics}
            aria-label="Reject optional analytics and close"
            className="rounded-lg p-1 text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
          Essential cookies handle secure login and bag checkout. With your consent, we use privacy-safe first-party visitor analytics (no IP storage, emails, or fingerprinting) to improve fits and stock.{" "}
          <Link
            to="/privacy"
            className="font-medium text-foreground underline underline-offset-2 hover:text-primary transition-colors"
          >
            Privacy Policy
          </Link>
        </p>

        {showPreferences ? (
          <div className="mt-3.5 space-y-2.5 rounded-xl border border-border bg-secondary/40 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-foreground">Essential Cookies</p>
                <p className="text-[11px] text-muted-foreground">Required for auth, cart &amp; Razorpay security.</p>
              </div>
              <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-600">
                Always On
              </span>
            </div>
            <label className="flex items-center justify-between gap-2 border-t border-border pt-2.5 cursor-pointer">
              <div>
                <p className="font-semibold text-foreground">First-Party Store Analytics</p>
                <p className="text-[11px] text-muted-foreground">
                  Consented shopping journey &amp; product discovery metrics.
                </p>
              </div>
              <input
                type="checkbox"
                checked={analyticsEnabled}
                onChange={(e) => setAnalyticsEnabled(e.target.checked)}
                className="h-4 w-4 accent-black"
              />
            </label>
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2 pt-1">
          {showPreferences ? (
            <>
              <button
                type="button"
                onClick={handleSavePreferences}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-foreground px-4 py-2.5 text-xs font-semibold text-background shadow hover:opacity-90 transition-all cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                Save Preferences
              </button>
              <button
                type="button"
                onClick={() => setShowPreferences(false)}
                className="inline-flex items-center justify-center rounded-xl border border-border bg-secondary/60 px-3.5 py-2.5 text-xs font-medium text-foreground hover:bg-secondary transition-all cursor-pointer"
              >
                Back
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleAcceptAnalytics}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-foreground px-3.5 py-2.5 text-xs font-semibold text-background shadow hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Accept Analytics
              </button>
              <button
                type="button"
                onClick={handleRejectAnalytics}
                className="inline-flex items-center justify-center rounded-xl border border-border bg-secondary/60 px-3 py-2.5 text-xs font-medium text-foreground hover:bg-secondary active:scale-[0.98] transition-all cursor-pointer"
              >
                Reject
              </button>
              <button
                type="button"
                onClick={() => setShowPreferences(true)}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-border px-2.5 py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary/50 transition-all cursor-pointer"
                aria-label="Manage cookie and analytics preferences"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Manage</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
