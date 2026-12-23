import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  HeadContent,
  Scripts,
  useLocation,
} from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";

import appCss from "../styles.css?url";
import "../styles.css";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { FloatingWhatsApp } from "@/components/floating-whatsapp";
import { CookieConsentBanner } from "@/components/cookie-consent-banner";

const AutoCouponPopup = lazy(() =>
  import("@/components/coupons/auto-coupon-popup").then((m) => ({
    default: m.AutoCouponPopup,
  })),
);
import { useCartSync } from "@/hooks/use-cart-sync";
import { useCatalogSync } from "@/lib/catalog-sync";
import { useAuth } from "@/hooks/use-auth";
import { isStaffRole } from "@/lib/auth.types";
import { getVisitorAnalyticsStatusServerFn } from "@/lib/visitor-analytics.functions";
import {
  initVisitorTracker,
  setAnalyticsBootstrapTrigger,
  trackRouteActivity,
  updateVisitorTrackerState,
} from "@/lib/visitor-tracker";
import { publishedWebsiteConfigQuery } from "@/hooks/use-website-config";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <title>Page Not Found | RIOTOUS Streetwear Official</title>
      <div className="max-w-md text-center">
        <h1 className="text-8xl font-black tracking-tight">404</h1>
        <p className="mt-4 text-sm text-muted-foreground">This page hasn't been printed yet.</p>
        <div className="mt-8">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-full bg-foreground px-6 py-3 text-sm font-medium text-background transition-opacity hover:opacity-90"
          >
            Back home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: any; reset: () => void }) {
  console.error(error);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <title>Something Went Wrong | RIOTOUS Store Support</title>
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight">Something didn't load.</h1>
        <p className="mt-2 text-sm text-muted-foreground">Give it another try or head home.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              window.location.reload();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-full bg-foreground px-5 py-2.5 text-sm font-medium text-background transition-opacity hover:opacity-90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-full border border-border px-5 py-2.5 text-sm font-medium transition-colors hover:bg-secondary"
          >
            Home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "RIOTOUS | Premium DTF Printed Streetwear India" },
      { name: "author", content: "RIOTOUS" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "RIOTOUS" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "preload",
        as: "style",
        href: import.meta.env.DEV ? `${appCss}?direct` : appCss,
      },
      {
        rel: "stylesheet",
        href: import.meta.env.DEV ? `${appCss}?direct` : appCss,
      },
      {
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href: "/assets/fonts/inter-400.woff2",
        crossOrigin: "anonymous",
      },
      {
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href: "/assets/fonts/inter-600.woff2",
        crossOrigin: "anonymous",
      },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "icon", href: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { rel: "icon", href: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { rel: "icon", href: "/favicon.png", sizes: "192x192", type: "image/png" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      {
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href: "/assets/fonts/archivo-black.woff2",
        crossOrigin: "anonymous",
      },
      {
        rel: "preload",
        as: "image",
        href: "/assets/riotous-logo.png",
        fetchPriority: "high",
      },
      { rel: "dns-prefetch", href: "https://www.googletagmanager.com" },
      { rel: "dns-prefetch", href: "https://connect.facebook.net" },
    ],
    scripts: [
      {
        type: "text/javascript",
        children: `!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];
var loaded=false;
function loadFb(){
  if(loaded||typeof document==='undefined')return;
  loaded=true;
  t=b.createElement(e);t.async=!0;t.fetchPriority='low';
  t.src=v;s=b.getElementsByTagName(e)[0];
  if(s&&s.parentNode)s.parentNode.insertBefore(t,s);
  else document.head.appendChild(t);
}
if(typeof window!=='undefined'){
  if('requestIdleCallback' in window){
    requestIdleCallback(function(){setTimeout(loadFb,1800);});
  }else{
    setTimeout(loadFb,2200);
  }
  ['pointerdown','touchstart','scroll','keydown'].forEach(function(ev){
    window.addEventListener(ev,loadFb,{once:true,passive:true});
  });
}
}(window, document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '1254035627085424');
fbq('track', 'PageView');`,
      },
      {
        type: "text/javascript",
        children: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}

(function() {
  function loadGtag() {
    if (typeof window === 'undefined' || window.__gtagLoaded) return;
    var match = document.cookie.match(/(?:^|;\\s*)riotous_cookie_consent=([^;]+)/);
    if (!match || match[1] !== 'all') return;
    window.__gtagLoaded = true;
    gtag('js', new Date());
    gtag('config', 'G-1KHJNXYQ2E');
    var s = document.createElement('script');
    s.src = 'https://www.googletagmanager.com/gtag/js?id=G-1KHJNXYQ2E';
    s.async = true;
    s.fetchPriority = 'low';
    document.head.appendChild(s);
  }
  window.__triggerAnalyticsConsent = loadGtag;
  if (typeof window !== 'undefined') {
    if ('requestIdleCallback' in window) {
      requestIdleCallback(function() { setTimeout(loadGtag, 2000); });
    } else {
      setTimeout(loadGtag, 2500);
    }
    ['pointerdown', 'touchstart', 'scroll', 'keydown'].forEach(function(ev) {
      window.addEventListener(ev, loadGtag, { once: true, passive: true });
    });
    window.addEventListener('cookie_consent_accepted', loadGtag);
  }
})();`,
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <noscript
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html:
              '<img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=1254035627085424&ev=PageView&noscript=1" alt="" />',
          }}
        />
      </head>
      <body suppressHydrationWarning>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <AppShell />
    </QueryClientProvider>
  );
}

function AppShell() {
  useCartSync();
  const { queryClient } = Route.useRouteContext();
  useCatalogSync(queryClient);
  const { user } = useAuth();
  const location = useLocation();
  const isStaffUser = isStaffRole(user?.role);
  const isStaffRef = useRef(isStaffUser);
  isStaffRef.current = isStaffUser;

  const isPopNavigationRef = useRef(false);

  useEffect(() => {
    const onPopState = () => {
      isPopNavigationRef.current = true;
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (isPopNavigationRef.current) {
      isPopNavigationRef.current = false;
      return;
    }
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [location.pathname]);

  useEffect(() => {
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let resolved = false;

    const bootstrap = () => {
      if (!active || resolved) return;
      getVisitorAnalyticsStatusServerFn()
        .then((res) => {
          if (!active) return;
          resolved = true;
          const staffNow = isStaffRef.current;
          initVisitorTracker({ enabled: Boolean(res?.enabled), isStaff: staffNow });
          updateVisitorTrackerState({ enabled: Boolean(res?.enabled), isStaff: staffNow });
          if (res?.enabled && !staffNow) {
            const currentPath =
              typeof window !== "undefined" ? window.location.pathname : "/";
            trackRouteActivity(currentPath);
          }
        })
        .catch(() => {
          if (active && !resolved && !retryTimer) {
            retryTimer = setTimeout(() => {
              retryTimer = null;
              bootstrap();
            }, 1500);
          }
        });
    };

    setAnalyticsBootstrapTrigger(bootstrap);
    const t = setTimeout(bootstrap, 30);
    return () => {
      active = false;
      setAnalyticsBootstrapTrigger(null);
      clearTimeout(t);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  useEffect(() => {
    updateVisitorTrackerState({ isStaff: isStaffUser });
  }, [isStaffUser]);

  useEffect(() => {
    trackRouteActivity(location.pathname);
  }, [location.pathname]);
  const isAuthPage = location.pathname === "/auth" || location.pathname.startsWith("/auth/");
  const isAdminPage = location.pathname.startsWith("/admin");
  const isCheckoutPage = location.pathname === "/checkout";

  return (
    <div className="flex min-h-screen flex-col relative w-full max-w-full overflow-x-hidden md:overflow-x-visible">
      {!isAdminPage && <SiteHeader />}
      <main
        className={
          isAuthPage || isAdminPage
            ? "flex-1 flex flex-col w-full max-w-full"
            : isCheckoutPage
              ? "flex-1 pt-16 md:pt-20 w-full max-w-full"
              : "flex-1 pt-16 md:pt-20 w-full max-w-full"
        }
      >
        <Outlet />
      </main>
      {!isAuthPage && !isAdminPage && (
        <div className={isCheckoutPage ? "hidden md:block" : ""}>
          <SiteFooter />
        </div>
      )}
      {!isAdminPage && <CookieConsentBanner />}
      <Suspense fallback={null}>
        <AutoCouponPopup />
      </Suspense>
      <FloatingWhatsApp />
      <Toaster position="top-center" />
    </div>
  );
}
