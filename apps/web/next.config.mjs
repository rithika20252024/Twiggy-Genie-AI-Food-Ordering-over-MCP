import path from "node:path";

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@twiggy/db", "@twiggy/services"],
  outputFileTracingRoot: path.resolve("../../"),
};

export default nextConfig;
