import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  serverExternalPackages: ["@prisma/client","@clearplace/sqlite","@clearplace/postgres"],
  async headers() {
    return [{source:"/:path*",headers:[
      {key:"X-Content-Type-Options",value:"nosniff"},
      {key:"Referrer-Policy",value:"no-referrer"},
      {key:"Content-Security-Policy",value:"frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'"}
    ]}];
  }
};
export default config;
