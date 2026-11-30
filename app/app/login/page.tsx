import type { Metadata } from "next";
import { PERSONAS } from "@/lib/session";
import { LoginClient } from "./LoginClient";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/overview";
  return <LoginClient next={safeNext} personas={PERSONAS} googleClientId={process.env.GOOGLE_CLIENT_ID ?? null} />;
}
