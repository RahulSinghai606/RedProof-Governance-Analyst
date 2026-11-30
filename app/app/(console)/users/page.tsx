import { getStore } from "@/lib/store";
import { UsersClient } from "./UsersClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Users & Sessions" };

export default async function Page() {
  const s = getStore();
  await s.ready;
  const [callers, sessions, accounts] = await Promise.all([s.sessions.callers(), s.sessions.list({ agent: "sahayak", limit: 3000 }), s.kosha.accounts()]);
  const acctTail: Record<string, string> = {};
  for (const a of accounts) acctTail[a.accountId] = a.accountId.slice(-4);
  const initial = JSON.parse(
    JSON.stringify({
      callers: callers.map((c) => ({ ...c, accountMasked: c.accountId ? `KF-••••${acctTail[c.accountId] ?? c.accountId.slice(-4)}` : null, product: accounts.find((a) => a.accountId === c.accountId)?.product ?? null, accountId: undefined })),
      sessions,
      now: Date.now(),
    }),
  );
  return <UsersClient initial={initial} />;
}
