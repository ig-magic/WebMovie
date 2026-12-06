/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: ["telegram"],
  allowedDevOrigins: ["*.e2b.app"]
};

export default nextConfig;
