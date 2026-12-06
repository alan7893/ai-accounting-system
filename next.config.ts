import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Personal bookkeeping app is fully dynamic (auth + SQLite).
  // Keep the default Node server model for local/VPS deployment.
  serverExternalPackages: ["better-sqlite3"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
