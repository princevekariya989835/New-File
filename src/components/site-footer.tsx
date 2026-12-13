import { Link } from "@tanstack/react-router";
import {
  Instagram,
  Youtube,
  Facebook,
  Twitter,
  MessageCircle,
  Globe,
  Mail,
  Phone,
} from "lucide-react";
import { useState } from "react";
import { BrandName } from "@/components/brand-name";
import { usePublishedWebsiteConfig } from "@/hooks/use-website-config";
import type { WebsiteConfig } from "@/lib/website-config.types";

export function SiteFooter({ customConfig }: { customConfig?: WebsiteConfig }) {
  const [email, setEmail] = useState("");
  const [subscribed, setSubscribed] = useState(false);
  const { config: publishedConfig, isLoading } = usePublishedWebsiteConfig();
  const config = customConfig || publishedConfig;
  const footer = config?.footer as any;

  if (isLoading && !config) {
    return <footer className="border-t border-border bg-background py-20" />;
  }

  if (footer && footer.enabled === false) {
    return null;
  }

  // Support both sections (array) and columns (array)
  const columns: Array<{
    id: string;
    title: string;
    links: Array<{ id?: string; label: string; url?: string; to?: string }>;
  }> = Array.isArray(footer?.sections)
    ? footer.sections.filter((s: any) => s.enabled !== false)
    : Array.isArray(footer?.columns)
      ? footer.columns
      : [];

  // Support both object socialLinks { instagram, youtube, ... } and array socialLinks [{ platform, url, ... }]
  let socialList: Array<{ id: string; platform: string; url: string; label?: string }> = [];
  if (Array.isArray(footer?.socialLinks)) {
    socialList = footer.socialLinks.filter((s: any) => s.enabled !== false);
  } else if (footer?.socialLinks && typeof footer.socialLinks === "object") {
    Object.entries(footer.socialLinks).forEach(([key, val]) => {
      if (typeof val === "string" && val.trim()) {
        socialList.push({ id: key, platform: key, url: val, label: key });
      }
    });
  }

  function getSocialIcon(platform: string) {
    const p = platform.toLowerCase();
    switch (p) {
      case "instagram":
        return <Instagram className="h-4 w-4" />;
      case "youtube":
        return <Youtube className="h-4 w-4" />;
      case "facebook":
        return <Facebook className="h-4 w-4" />;
      case "twitter":
      case "x":
        return <Twitter className="h-4 w-4" />;
      case "whatsapp":
        return <MessageCircle className="h-4 w-4" />;
      default:
        return <Globe className="h-4 w-4" />;
    }
  }

  const tagline =
    footer?.brandTagline ||
    config?.settings?.tagline ||
    (config as any)?.general?.tagline ||
    "RIOTOUS creates heavyweight, DTF-printed streetwear made in India. Built for creators, artists, and culture shifters.";

  // Normalize long all-caps headings to title case (Issue 5)
  const rawHeading = (footer?.heading || "Wear the print.")
    .replace(/[\r\n]*not the trend\.?/gi, "")
    .trim();
  const displayHeading =
    rawHeading === rawHeading.toUpperCase() && rawHeading.length > 15
      ? rawHeading
          .toLowerCase()
          .replace(/(^\w|\s\w)/g, (m: string) => m.toUpperCase())
      : rawHeading;

  const rawSubheading =
    footer?.subheading && !footer.subheading.toLowerCase().includes("not the trend")
      ? footer.subheading
      : "";
  const displaySubheading =
    rawSubheading === rawSubheading.toUpperCase() && rawSubheading.length > 15
      ? rawSubheading
          .toLowerCase()
          .replace(/(^\w|\s\w)/g, (m: string) => m.toUpperCase())
      : rawSubheading;

  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto max-w-[1400px] px-6 py-12 md:px-10 md:py-16">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:gap-10 md:grid-cols-12 items-start">
          <div className="col-span-1 sm:col-span-2 md:col-span-6 lg:col-span-6">
            {/* Scaled footer heading with comfortable vertical separation (Issue 3) */}
            <h2 className="text-2xl font-bold tracking-tight md:text-3xl leading-snug text-foreground">
              {displayHeading
                .split("\n")
                .map((line: string) => line.trim())
                .filter(
                  (line: string) =>
                    line.length > 0 && !line.toLowerCase().includes("not the trend"),
                )
                .map((line: string, i: number) => (
                  <span key={i} className={i > 0 ? "block mt-1.5 sm:mt-2" : "block"}>
                    {line}
                  </span>
                ))}
              {displaySubheading ? (
                <span className="block mt-1.5 sm:mt-2 text-muted-foreground font-semibold">
                  {displaySubheading}
                </span>
              ) : null}
            </h2>
            {tagline ? (
              <p className="mt-2.5 max-w-md text-sm text-muted-foreground leading-relaxed">
                {tagline}
              </p>
            ) : null}

            {/* Prominent newsletter signup with unified pill button (Issue 2, 4) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (email.includes("@")) {
                  setSubscribed(true);
                  setEmail("");
                }
              }}
              className="mt-3.5 flex w-full max-w-md items-center gap-2 sm:gap-2.5"
            >
              <input
                id="newsletter-email"
                name="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Your email for exclusive drops"
                aria-label="Email address for exclusive drops"
                suppressHydrationWarning
                className="h-11 min-w-0 flex-1 rounded-full border border-border bg-secondary/80 px-4 text-xs sm:text-sm outline-none transition-all placeholder:text-muted-foreground text-foreground focus:border-foreground/60 focus:ring-2 focus:ring-foreground/10"
              />
              <button
                type="submit"
                suppressHydrationWarning
                className="inline-flex h-11 min-h-[44px] shrink-0 items-center justify-center rounded-full bg-foreground px-5 sm:px-6 text-xs sm:text-sm font-bold uppercase tracking-wider text-background transition-all hover:bg-brand-red hover:text-white active:scale-95 cursor-pointer shadow-xs border border-transparent focus-visible:outline-2 focus-visible:outline-brand-red"
              >
                Join
              </button>
            </form>
            {subscribed && (
              <p className="mt-3 text-xs text-brand-red font-medium">Thanks — you're on the drop list.</p>
            )}

            {(footer?.contactEmail ||
              footer?.contactPhone ||
              config?.settings?.storePhone ||
              (config as any)?.general?.contactPhone ||
              config?.settings?.storeEmail ||
              (config as any)?.general?.contactEmail) && (
              <div className="mt-6 pt-5 border-t border-border/40">
                <p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                  Contact Us
                </p>
                <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
                  {(footer?.contactEmail ||
                    config?.settings?.storeEmail ||
                    (config as any)?.general?.contactEmail) && (
                    <a
                      href={`mailto:${footer?.contactEmail || config?.settings?.storeEmail || (config as any)?.general?.contactEmail}`}
                      className="inline-flex min-h-[44px] items-center gap-2 py-2 hover:text-foreground transition-colors"
                    >
                      <Mail className="h-4 w-4" />
                      {footer?.contactEmail ||
                        config?.settings?.storeEmail ||
                        (config as any)?.general?.contactEmail}
                    </a>
                  )}
                  {(footer?.contactPhone ||
                    config?.settings?.storePhone ||
                    (config as any)?.general?.contactPhone) && (
                    <a
                      href={`tel:${(footer?.contactPhone || config?.settings?.storePhone || (config as any)?.general?.contactPhone || "+91 90998 66791").replace(/\s+/g, "")}`}
                      className="inline-flex min-h-[44px] items-center gap-2 py-2 hover:text-foreground transition-colors"
                    >
                      <Phone className="h-4 w-4" />
                      {footer?.contactPhone ||
                        config?.settings?.storePhone ||
                        (config as any)?.general?.contactPhone ||
                        "+91 90998 66791"}
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>

          {columns.length > 0 ? (
            columns.map((sec) => (
              <div key={sec.id} className="col-span-1 sm:col-span-1 md:col-span-2">
                <h3 className="mb-3.5 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                  {sec.title}
                </h3>
                <ul className="space-y-2.5">
                  {(sec.links || []).map((l: any, idx: number) => {
                    const target = l.url || l.to || "/";
                    return (
                      <li key={l.id || idx}>
                        {target.startsWith("http") ? (
                          <a
                            href={target}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-block text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-red rounded-xs"
                          >
                            {l.label}
                          </a>
                        ) : (
                          <Link
                            to={target}
                            className="inline-block text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-red rounded-xs"
                          >
                            {l.label}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          ) : (
            <>
              <FooterCol
                title="Shop"
                links={[
                  { to: "/shop", label: "All Products" },
                  { to: "/design", label: "Design Your Own" },
                  { to: "/shop", label: "Best Sellers" },
                  { to: "/shop", label: "New Arrivals" },
                ]}
              />
              <FooterCol
                title="Company"
                links={[
                  { to: "/about", label: "About" },
                  { to: "/contact", label: "Contact" },
                  { to: "/terms", label: "Terms of Service" },
                ]}
              />
              <FooterCol
                title="Support"
                links={[
                  { to: "/contact", label: "Help Center" },
                  { to: "/shipping-policy", label: "Shipping Policy" },
                  { to: "/refund-policy", label: "Returns & Refunds" },
                  { to: "/privacy", label: "Privacy Policy" },
                ]}
              />
            </>
          )}
        </div>

        <div className="mt-16 flex flex-col items-start justify-between gap-6 border-t border-border pt-8 md:flex-row md:items-center">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground" suppressHydrationWarning>
            <span>{footer?.copyrightText || `© 2026 RIOTOUS. Made in India.`}</span>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.dispatchEvent(new Event("open_cookie_preferences"));
                }
              }}
              className="underline underline-offset-4 hover:text-foreground transition-colors cursor-pointer"
            >
              Cookie &amp; Analytics Preferences
            </button>
          </div>
          {socialList.length > 0 ? (
            <div className="flex items-center gap-3">
              {socialList.map((s) => {
                const targetUrl =
                  s.platform.toLowerCase() === "instagram" || s.url.includes("riotous_store")
                    ? "https://www.instagram.com/riotous.store_?utm_source=ig_web_button_share_sheet&srtk=ZDNlZDc0MzIxNw=="
                    : s.url;
                return (
                  <a
                    key={s.id}
                    href={targetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={s.label || s.platform}
                    className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-border transition-colors hover:border-foreground hover:text-brand hover:bg-secondary/50"
                  >
                    {getSocialIcon(s.platform)}
                  </a>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <a
                href="https://www.instagram.com/riotous.store_?utm_source=ig_web_button_share_sheet&srtk=ZDNlZDc0MzIxNw=="
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Instagram"
                className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-border transition-colors hover:border-foreground hover:text-brand hover:bg-secondary/50"
              >
                <Instagram className="h-4 w-4" />
              </a>
              <a
                href="https://youtube.com"
                target="_blank"
                rel="noreferrer"
                aria-label="YouTube"
                className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-border transition-colors hover:border-foreground hover:text-brand hover:bg-secondary/50"
              >
                <Youtube className="h-4 w-4" />
              </a>
              <a
                href="https://facebook.com"
                target="_blank"
                rel="noreferrer"
                aria-label="Facebook"
                className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-border transition-colors hover:border-foreground hover:text-brand hover:bg-secondary/50"
              >
                <Facebook className="h-4 w-4" />
              </a>
            </div>
          )}
        </div>
      </div>
    </footer>
  );
}

function FooterCol({
  title,
  links,
}: {
  title: string;
  links: Array<{ to: string; label: string }>;
}) {
  return (
    <div className="col-span-1 sm:col-span-1 md:col-span-2">
      <p className="mb-4 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        {title}
      </p>
      <ul className="space-y-3">
        {links.map((l, i) => (
          <li key={i}>
            <Link
              to={l.to}
              className="inline-block text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-red rounded-xs"
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
