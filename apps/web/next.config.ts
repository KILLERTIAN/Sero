import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  transpilePackages: ["@workspace/ui"],
  // Emits a self-contained server plus only the node_modules actually reached,
  // which is what makes a Docker image of a pnpm monorepo tractable: without
  // it the runtime stage has to carry the whole workspace and its symlinked
  // store. Coolify serves the result with `node apps/web/server.js`.
  output: "standalone",
}

export default nextConfig
