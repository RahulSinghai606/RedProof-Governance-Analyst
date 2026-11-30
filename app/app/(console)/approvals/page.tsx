import { getStore } from "@/lib/store";
import { ApprovalsClient } from "./ApprovalsClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Approvals" };

export default async function Page() {
  const s = getStore();
  await s.ready;
  const approvals = await s.approvals.list({ limit: 200 });
  const pending = approvals.filter((a) => a.status === "pending").length;
  const initial = JSON.parse(JSON.stringify({ approvals, pending, now: Date.now() }));
  return <ApprovalsClient initial={initial} />;
}
