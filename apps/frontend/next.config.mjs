/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Emits a self-contained server bundle so the runtime image does not need the
  // full node_modules tree.
  output: 'standalone',
  // The shared event/DTO contracts ship as TypeScript source from the monorepo.
  transpilePackages: ['@platform/contracts'],
  poweredByHeader: false,
};

export default nextConfig;
