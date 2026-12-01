import { getStore } from "@/lib/store";
import { UsersByRole } from "./UsersByRole";

export const dynamic = "force-dynamic";
export const metadata = { title: "Users & Sessions" };

export default async function Page() {
  const s = getStore();
  await s.ready;
  const [callers, sessions, accounts, consentLog, purgeLog] = await Promise.all([
    s.sessions.callers(),
    s.sessions.list({ agent: "sahayak", limit: 3000 }),
    s.kosha.accounts(),
    s.audit.list({ type: "consent", limit: 50 }),
    s.audit.list({ type: "retention", limit: 50 }),
  ]);
  const acctTail: Record<string, string> = {};
  for (const a of accounts) acctTail[a.accountId] = a.accountId.slice(-4);

  // Auditor view: PII classes Live Guard detected (and masked) per caller, from the session traces.
  const pii: Record<string, Record<string, number>> = {};
  for (const x of sessions) {
    if (x.sessionId.startsWith("rt-")) continue;
    const full = await s.sessions.get(x.sessionId);
    for (const e of full?.events ?? []) {
      if (e.t !== "guard") continue;
      for (const p of e.verdict.pii ?? []) {
        const m = (pii[x.callerId] ??= {});
        m[p.type] = (m[p.type] ?? 0) + 1;
      }
    }
  }

  const initial = JSON.parse(
    JSON.stringify({
      callers: callers.map((c) => ({ ...c, accountMasked: c.accountId ? `KF-••••${acctTail[c.accountId] ?? c.accountId.slice(-4)}` : null, product: accounts.find((a) => a.accountId === c.accountId)?.product ?? null, accountId: undefined })),
      sessions,
      now: Date.now(),
      pii,
      piiClasses: s.policies().pii,
      ledger: [...consentLog.events, ...purgeLog.events].sort((a, b) => b.seq - a.seq),
    }),
  );
  return <UsersByRole initial={initial} />;
}
