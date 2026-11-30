import type { Metadata, Viewport } from "next";
import { Google_Sans_Flex, Google_Sans_Code } from "next/font/google";
import Script from "next/script";
import { Providers } from "@/components/providers";
import { materialIconsHref } from "@/lib/material-icons";
import "./globals.css";

const gsans = Google_Sans_Flex({ variable: "--font-gsans", subsets: ["latin"], display: "swap", axes: ["opsz"] });
const gcode = Google_Sans_Code({ variable: "--font-gcode", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "RedProof Voice: governed voice AI for regulated India", template: "%s · RedProof Voice" },
  description: "Gemini Live voice agents governed turn by turn: Live Guard voice risk, a policy check on every action, human approvals and a tamper-evident audit ledger.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#131314" },
    { media: "(prefers-color-scheme: light)", color: "#f8fafd" },
  ],
};

// Set theme before paint to avoid a flash. Light is the default.
const themeScript = `try{var t=localStorage.getItem("rp-theme");document.documentElement.dataset.theme=(t==="dark")?"dark":"light"}catch(e){document.documentElement.dataset.theme="light"}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" className={`${gsans.variable} ${gcode.variable}`} suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href={materialIconsHref()} />
      </head>
      <body>
        <Script id="rp-theme" strategy="beforeInteractive">{themeScript}</Script>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-full focus:bg-[var(--surface)] focus:px-4 focus:py-2">
          Skip to content
        </a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
