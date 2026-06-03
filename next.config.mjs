/** @type {import('next').NextConfig} */
const nextConfig = {
  // The Agent SDK spawns a subprocess and must not be bundled by Next.
  serverExternalPackages: ["@anthropic-ai/claude-agent-sdk"],
  // No ESLint configured in this project; keep TypeScript checking on.
  eslint: { ignoreDuringBuilds: true },
}

export default nextConfig
