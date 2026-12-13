import { useState, useEffect } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BrandName } from "@/components/brand-name";
import { getCookie } from "@/lib/cookie";
import {
  CONSENT_COOKIE_KEY,
  grantAnalyticsConsentClient,
  withdrawAnalyticsConsentClient,
} from "@/components/cookie-consent-banner";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy | RIOTOUS Official Streetwear Store" },
      {
        name: "description",
        content:
          "Privacy policy detailing how RIOTOUS collects, secures, and handles customer data, optional visitor analytics, and checkout transactions.",
      },
      { name: "robots", content: "index, follow" },
      { property: "og:title", content: "Privacy Policy | RIOTOUS Official Streetwear Store" },
      {
        property: "og:description",
        content:
          "Privacy policy detailing how RIOTOUS collects, secures, and handles customer data, optional visitor analytics, and checkout transactions.",
      },
      { property: "og:url", content: "https://riotous.store/privacy" },
      { property: "og:image", content: "https://riotous.store/assets/riotous-logo.png" },
      { name: "twitter:image", content: "https://riotous.store/assets/riotous-logo.png" },
    ],
    links: [{ rel: "canonical", href: "https://riotous.store/privacy" }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            {
              "@type": "ListItem",
              position: 1,
              name: "Home",
              item: "https://riotous.store/",
            },
            {
              "@type": "ListItem",
              position: 2,
              name: "Privacy Policy",
              item: "https://riotous.store/privacy",
            },
          ],
        }),
      },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  const [consentState, setConsentState] = useState<"all" | "essential" | "unset">("unset");
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  useEffect(() => {
    const cur = getCookie(CONSENT_COOKIE_KEY);
    if (cur === "all") setConsentState("all");
    else if (cur === "essential") setConsentState("essential");
    else setConsentState("unset");
  }, []);

  const handleWithdrawAndErase = () => {
    withdrawAnalyticsConsentClient();
    setConsentState("essential");
    setActionMessage(
      "Analytics consent withdrawn and first-party visitor tracking cookies/records requested for removal.",
    );
  };

  const handleAccept = () => {
    grantAnalyticsConsentClient();
    setConsentState("all");
    setActionMessage("First-party visitor analytics preference saved (consented).");
  };

  return (
    <div className="mx-auto max-w-4xl px-6 py-16 md:px-10">
      <div className="mb-8">
        <Link
          to="/"
          className="text-xs uppercase tracking-widest text-muted-foreground hover:underline"
        >
          ← Back to store
        </Link>
        <h1 className="mt-4 text-4xl font-black tracking-tight">Privacy Policy</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated: December 13, 2026</p>
      </div>

      <div className="prose prose-neutral max-w-none space-y-6 text-foreground">
        <section className="space-y-3">
          <h2 className="text-xl font-bold">1. Information We Collect</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            At <BrandName />, we collect personal information you provide when creating an account,
            placing an order, or contacting customer support. This includes your name, email
            address, shipping address, phone number, and custom design submissions.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold">2. How We Use Your Information</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            We use your data strictly to process and fulfill your orders, send order confirmation
            invoices, provide customer support updates, and secure your account via OTP
            verification. We do not sell or trade your personal data to third parties.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold">3. First-Party Visitor Analytics &amp; Cookies</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            We use strictly essential cookies to maintain user sessions, shopping cart items, and
            payment integrity. When you explicitly grant analytics consent, we operate a privacy-focused,
            first-party visitor analytics service on our isolated infrastructure solely to understand
            product popularity, checkout conversion drop-offs, and storefront performance.
          </p>
          <ul className="list-disc pl-5 text-sm leading-relaxed text-muted-foreground space-y-1.5">
            <li>
              <strong>What is collected (only after consent):</strong> random first-party visitor and
              session IDs, pseudonymous customer references when signed in, approximate city/region/country,
              coarse device/browser family, pages viewed, product &amp; variant selections, cart activity,
              coupon interactions, and verified order completion values.
            </li>
            <li>
              <strong>What is never collected or stored in analytics:</strong> raw IP addresses, browser
              fingerprints, passwords, authentication tokens, card/payment credentials, customer email
              addresses, phone numbers, shipping addresses, or raw search query text.
            </li>
            <li>
              <strong>Data retention schedules:</strong> Individual event logs and visitor sessions are
              automatically purged after <strong>7 days</strong>; abandoned cart recovery records expire
              after <strong>30 days</strong>; only anonymized daily summary totals are kept long-term.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold">4. Data Security</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            We employ industry-standard security protocols, encrypted password hashing, and HMAC-authenticated
            worker-to-worker requests to safeguard your information. Analytics preferences never block essential
            login, cart, or checkout workflows.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold">5. Your Privacy Controls &amp; Rights</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            You may review or change your analytics consent or request deletion of your personal account
            data at any time below, or via our{" "}
            <Link to="/contact" className="text-primary hover:underline font-medium">
              Contact page
            </Link>
            .
          </p>

          <div className="mt-3 rounded-2xl border border-border bg-secondary/30 p-5 not-prose space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-foreground">Visitor Analytics Consent Status</p>
                <p className="text-xs text-muted-foreground">
                  Current selection:{" "}
                  <strong className="text-foreground">
                    {consentState === "all"
                      ? "Analytics Enabled (Consented)"
                      : consentState === "essential"
                        ? "Essential Only (Analytics Rejected)"
                        : "Not Yet Selected (No Analytics Active)"}
                  </strong>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {consentState !== "all" ? (
                  <button
                    type="button"
                    onClick={handleAccept}
                    className="rounded-xl bg-foreground px-4 py-2 text-xs font-semibold text-background hover:opacity-90 cursor-pointer"
                  >
                    Accept Analytics
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={handleWithdrawAndErase}
                  className="rounded-xl border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-secondary cursor-pointer"
                >
                  Withdraw Consent &amp; Erase Visitor Data
                </button>
              </div>
            </div>
            {actionMessage && (
              <p className="text-xs font-medium text-emerald-600">{actionMessage}</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
