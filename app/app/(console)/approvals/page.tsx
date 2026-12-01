import { getStore } from "@/lib/store";
import { ApprovalsByRole } from "./ApprovalsByRole";

export const dynamic = "force-dynamic";
export const metadata = { title: "Approvals" };

export default async function Page() {
  const s = getStore();
  await s.ready;
  const [approvals, ledger] = await Promise.all([s.approvals.list({ limit: 200 }), s.audit.list({ type: "approval", limit: 1000 })]);
  const pending = approvals.filter((a) => a.status === "pending").length;
  // ledger + rule names are only used by the auditor's read-only register
  const rules = s.policies().rules.map((r) => ({ id: r.id, name: r.name, regulation: r.regulation, owasp: r.owasp ?? null }));
  const initial = JSON.parse(JSON.stringify({ approvals, pending, now: Date.now(), ledger: ledger.events, rules }));
  return <ApprovalsByRole initial={initial} />;
}
