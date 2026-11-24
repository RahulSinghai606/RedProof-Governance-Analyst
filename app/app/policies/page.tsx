import { getStore } from "@/lib/store";
import { PoliciesClient, type PoliciesData } from "./PoliciesClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Policies" };

export default async function Page() {
  const s = getStore();
  await s.ready;
  const sessions = await s.sessions.list({ agent: "sahayak", limit: 3000 });
  const risks = sessions.filter((x) => x.source !== "redteam" && x.lastAt > Date.now() - 24 * 3600_000).flatMap((x) => x.risks);
  const counts = s.audit.countByType(24 * 3600_000);
  const data: PoliciesData = {
    ...s.policies(),
    controls: s.controls(),
    risks,
    now: Date.now(),
    purges24h: counts["retention.purge"] ?? 0,
    consentWithdrawn24h: counts["consent.withdrawn"] ?? 0,
  };
  return <PoliciesClient initial={JSON.parse(JSON.stringify(data))} />;
}
