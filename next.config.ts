import type { NextConfig } from "next";
import path from "path";

const stylesPath = path.join(process.cwd(), "src", "styles");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Service-Worker-Allowed",
            value: "/",
          },
        ],
      },
    ];
  },
  sassOptions: {
    // sass-loader uses the modern Sass API; both option names are
    // accepted by Sass but `loadPaths` is the canonical modern one.
    loadPaths: [stylesPath],
    includePaths: [stylesPath],
  },
};

export default nextConfig;
