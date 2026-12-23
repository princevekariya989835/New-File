import { defineConfig, loadEnv } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";
import path from "path";

// Load ALL env vars into process.env for server-side code (server routes / server functions).
const serverEnv = loadEnv(process.env.NODE_ENV || "development", process.cwd(), "");
Object.assign(process.env, serverEnv);

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "./src"),
      // React Email's htmlparser2 needs entities v4 deep imports; force the
      // hoisted v4.5.0 copy so any nested newer copy is never used.
      "entities/lib/decode.js": path.resolve(process.cwd(), "node_modules/entities/lib/decode.js"),
      "entities/lib/encode.js": path.resolve(process.cwd(), "node_modules/entities/lib/encode.js"),
      entities: path.resolve(process.cwd(), "node_modules/entities"),
    },
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
    ],
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,
  },
  optimizeDeps: {
    exclude: [
      "@tanstack/react-start",
      "@tanstack/react-router",
      "@tanstack/react-router-devtools",
      "@tanstack/start-static-server-functions",
    ],
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "lucide-react",
      "zustand",
      "zustand/middleware",
      "sonner",
      "clsx",
      "tailwind-merge",
      "class-variance-authority",
    ],
  },
  environments: {
    client: {
      build: {
        rollupOptions: {
          output: {
            manualChunks(id) {
              if (!id.includes("node_modules")) {
                return undefined;
              }
              if (id.includes("fabric")) return "vendor-fabric";
              if (id.includes("recharts") || id.includes("d3-") || id.includes("lodash")) {
                return "vendor-charts";
              }
              if (id.includes("xlsx")) return "vendor-xlsx";
              if (id.includes("lucide-react")) return "vendor-icons";
              if (id.includes("@radix-ui")) return "vendor-radix";
              if (id.includes("@tanstack/")) return "vendor-tanstack";
              if (
                id.includes("/react/") ||
                id.includes("/react-dom/") ||
                id.includes("\\react\\") ||
                id.includes("\\react-dom\\") ||
                id.includes("scheduler")
              ) {
                return "vendor-react";
              }
              return undefined;
            },
          },
        },
      },
    },
  },
  build: {
    rollupOptions: {},
  },
  plugins: [
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart({
      client: { entry: "client" },
      server: { entry: "server" },
    }),
    nitro({
      preset:
        process.env.NITRO_PRESET || (process.env.CF_PAGES ? "cloudflare-pages" : "cloudflare_module"),
      compressPublicAssets: true,
      routeRules: {
        "/**": {
          headers: {
            "strict-transport-security": "max-age=31536000; includeSubDomains",
            "x-content-type-options": "nosniff",
          },
        },
        "/assets/**": { headers: { "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } },
        "/products/**": { headers: { "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } },
        "/videos/**": { headers: { "cache-control": "public, max-age=86400, stale-while-revalidate=86400", "x-content-type-options": "nosniff" } },
        "/favicon*": { headers: { "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" } },
        "/_server/**": { headers: { "cache-control": "no-store, no-cache, must-revalidate, max-age=0" } },
        "/_serverFn/**": { headers: { "cache-control": "no-store, no-cache, must-revalidate, max-age=0" } },
        "/api/media/**": { headers: { "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } },
        "/api/public/product-image": { headers: { "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } },
        "/api/public/review-image": { headers: { "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } },
        "/api/public/product": { headers: { "cache-control": "public, max-age=30, s-maxage=120, stale-while-revalidate=300", "x-content-type-options": "nosniff" } },
        "/api/public/related-products": { headers: { "cache-control": "public, max-age=60, s-maxage=180, stale-while-revalidate=600", "x-content-type-options": "nosniff" } },
        "/api/public/product-coupons": { headers: { "cache-control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300", "x-content-type-options": "nosniff" } },
        "/api/public/reviews": { headers: { "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300", "x-content-type-options": "nosniff" } },
        "/api/**": { headers: { "cache-control": "no-store, no-cache, must-revalidate, max-age=0" } },
      },
    }),
    viteReact(),
  ],
});
