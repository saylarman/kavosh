import type { NextConfig } from "next";

const apiOrigin = new URL(
  process.env.KAVOSH_API_ORIGIN ?? "http://127.0.0.1:3001",
);
if (
  !["http:", "https:"].includes(apiOrigin.protocol) ||
  apiOrigin.username ||
  apiOrigin.password
) {
  throw new Error(
    "KAVOSH_API_ORIGIN must be an HTTP origin without credentials",
  );
}

const config: NextConfig = {
  agentRules: false,
  poweredByHeader: false,
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: apiOrigin.origin + "/api/v1/:path*",
      },
    ];
  },
};

export default config;
