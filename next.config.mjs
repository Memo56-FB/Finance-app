import { randomUUID } from 'node:crypto';

/** @type {import("next").NextConfig} */
const nextConfig = {
  distDir: process.env.FINANCE_NEXT_DIST_DIR ?? '.next',
  env: { NEXT_PUBLIC_FINANCE_PWA_BUILD: process.env.VERCEL_GIT_COMMIT_SHA ?? randomUUID() },
  async headers() {
    return [{
      source: '/finance-sw.js',
      headers: [{ key: 'Cache-Control', value: 'no-cache' }],
    }];
  },
  experimental: { agentUpgrade: 'security' },
};
export default nextConfig;
