import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() { return [{ source: "/account-action", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "no-store" }] }]; },
};

export default nextConfig;
