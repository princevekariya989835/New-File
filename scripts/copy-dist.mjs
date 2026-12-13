import fs from "fs";
import path from "path";

const root = process.cwd();
const outputDir = path.join(root, ".output");
const distDir = path.join(root, "dist");
const outputPublicDir = path.join(outputDir, "public");

if (fs.existsSync(outputDir)) {
  if (fs.existsSync(distDir)) {
    fs.rmSync(distDir, { recursive: true, force: true });
  }
  fs.mkdirSync(distDir, { recursive: true });
  fs.cpSync(outputDir, distDir, { recursive: true });
  if (fs.existsSync(outputPublicDir)) {
    fs.cpSync(outputPublicDir, distDir, { recursive: true });
  }

  // Sync generated Wrangler config with root wrangler.json (single source of truth)
  const rootWrangler = JSON.parse(fs.readFileSync(path.join(root, "wrangler.json"), "utf8"));
  const wranglerPaths = [
    path.join(distDir, "server", "wrangler.json"),
    path.join(outputDir, "server", "wrangler.json"),
  ];

  for (const wPath of wranglerPaths) {
    if (fs.existsSync(wPath)) {
      try {
        const config = JSON.parse(fs.readFileSync(wPath, "utf8"));
        if (rootWrangler.name) {
          config.name = rootWrangler.name;
        }
        if (rootWrangler.account_id) {
          config.account_id = rootWrangler.account_id;
        }
        if (typeof rootWrangler.keep_vars === "boolean") {
          config.keep_vars = rootWrangler.keep_vars;
        }
        if (typeof rootWrangler.workers_dev === "boolean") {
          config.workers_dev = rootWrangler.workers_dev;
        }
        if (Array.isArray(rootWrangler.routes) && rootWrangler.routes.length > 0) {
          config.routes = rootWrangler.routes;
        }
        if (Array.isArray(rootWrangler.d1_databases) && rootWrangler.d1_databases.length > 0) {
          const wDir = path.dirname(wPath);
          config.d1_databases = rootWrangler.d1_databases.map((db) => {
            const entry = {
              binding: db.binding,
              database_name: db.database_name,
              database_id: db.database_id,
            };
            if (db.migrations_dir) {
              const absMigrations = path.resolve(root, db.migrations_dir);
              if (fs.existsSync(absMigrations)) {
                entry.migrations_dir = path.relative(wDir, absMigrations).replace(/\\/g, "/");
              }
            }
            return entry;
          });
        }
        if (config.assets && typeof config.assets === "object") {
          config.assets.directory = "../public";
        }
        if (rootWrangler.vars) {
          config.vars = { ...rootWrangler.vars, ...config.vars };
        }
        if (rootWrangler.observability) {
          config.observability = rootWrangler.observability;
        }
        fs.writeFileSync(wPath, JSON.stringify(config, null, 2), "utf8");
      } catch (err) {
        console.warn(`Could not patch ${wPath}:`, err);
      }
    }
  }

  console.log("✓ Successfully copied build output and synced D1 bindings");
}
