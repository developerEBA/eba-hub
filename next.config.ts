import type { NextConfig } from "next";
import { appSecurityHeaders } from "./src/lib/http-security-headers";

const nextConfig: NextConfig = {

  distDir: process.env.EBA_NEXT_DIST_DIR || ".next",
  experimental: {
    serverActions: { bodySizeLimit: "11mb" },
  },
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,

  logging: { incomingRequests: { ignore: [/\/api\/google\/callback(?:\?|$)/] } },
  serverExternalPackages: ["chess.js", "google-auth-library"],
  async headers() {
    return [
      { source: "/:path*", headers: appSecurityHeaders },
      {
        source: "/manifest.webmanifest",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, s-maxage=300, must-revalidate",
          },
        ],
      },
    ];
  },
  outputFileTracingIncludes: {
    "/api/calendar/sync": ["./node_modules/google-auth-library/**/*"],
    "/dashboard/calendar/api/**": ["./node_modules/google-auth-library/**/*"],
    "/api/google/**": ["./node_modules/google-auth-library/**/*", "./node_modules/gaxios/**/*", "./node_modules/gtoken/**/*"],
    "/dashboard/games": ["./node_modules/chess.js/**/*"],
    "/dashboard/games/**": ["./node_modules/chess.js/**/*"],
  },
  async redirects() {
    return [
      {
        source: "/accept-invitation",
        destination: "/sign-in",
        permanent: false,
      },
    ];
  },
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
