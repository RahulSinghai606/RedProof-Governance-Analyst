import { existsSync } from "node:fs";
import type { NextConfig } from "next";

// components/voice/VoiceConsole.tsx is the live voice console. If it is not present, alias the
// import to a console-side fallback panel so the build still succeeds.
const hasVoiceConsole = existsSync(new URL("./components/voice/VoiceConsole.tsx", import.meta.url));

// Served by a custom Node server (server.mjs) so the same process hosts the
// Gemini Live WebSocket bridge and the Next.js console.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
    resolveAlias: hasVoiceConsole ? {} : { "@/components/voice/VoiceConsole": "./components/console/VoiceConsoleFallback.tsx" },
  },
  devIndicators: false,
  serverExternalPackages: ["@google-cloud/firestore", "@google-cloud/bigquery", "ws"],
};

export default nextConfig;
