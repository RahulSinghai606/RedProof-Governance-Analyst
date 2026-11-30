import { getStore } from "@/lib/store";
import { AuditClient } from "./AuditClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Audit Ledger" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const session = typeof sp.session === "string" ? sp.session : undefined;
  const verify = sp.verify === "1";
  const s = getStore();
  await s.ready;
  const list = await s.audit.list({ limit: 300, sessionId: session });
  const initial = JSON.parse(JSON.stringify({ ...list, controls: s.controls(), now: Date.now() }));
  return <AuditClient initial={initial} session={session ?? null} autoVerify={verify} />;
}
