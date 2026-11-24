import { getStore } from "@/lib/store";
import { SCENARIOS } from "@/lib/sim";
import { LiveClient } from "./LiveClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Live Guard" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const s = getStore();
  await s.ready;
  const sessions = (await s.sessions.list({ agent: "sahayak", limit: 80 })).filter((x) => !x.sessionId.startsWith("rt-"));
  const focus = typeof sp.session === "string" ? sp.session : null;
  return <LiveClient initial={JSON.parse(JSON.stringify({ scenarios: SCENARIOS, sessions, focus }))} />;
}
