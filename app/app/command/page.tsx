import { getStore } from "@/lib/store";
import { buildSummary } from "@/lib/governance";
import { CommandClient } from "./CommandClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Command Centre" };

export default async function Page() {
  const s = getStore();
  await s.ready;
  const [summary, sessions] = await Promise.all([buildSummary(s), s.sessions.list({ agent: "command", limit: 5 })]);
  return <CommandClient initial={JSON.parse(JSON.stringify({ summary, lastSession: sessions[0]?.sessionId ?? null }))} />;
}
