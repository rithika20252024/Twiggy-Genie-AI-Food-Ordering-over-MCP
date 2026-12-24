import path from "node:path";

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@twiggy/db", "@twiggy/services"],
  // Keep Prisma outside the Next webpack bundle and trace its Linux engine
  // into each server function. Without this, Vercel deploys the route but the
  // first database call fails with "query engine ... rhel-openssl-3.0.x".
  serverExternalPackages: ["@prisma/client", "prisma"],
  outputFileTracingIncludes: {
    "/*": [
      "./node_modules/.prisma/client/**/*",
      "./node_modules/@prisma/client/**/*",
      "./node_modules/.pnpm/@prisma+client*/node_modules/.prisma/client/**/*",
      "../../node_modules/.prisma/client/**/*",
      "../../node_modules/@prisma/client/**/*",
      "../../node_modules/.pnpm/@prisma+client*/node_modules/.prisma/client/**/*",
    ],
  },
  outputFileTracingRoot: path.resolve("../../"),
};

export default nextConfig;
