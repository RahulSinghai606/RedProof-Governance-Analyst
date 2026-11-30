import { getStore } from "@/lib/store";
import { redteamSnapshot } from "./snapshot";
import { RedTeamClient } from "./RedTeamClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Red Team" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const initial = await redteamSnapshot(getStore());
  return <RedTeamClient initial={initial} openNew={sp.new === "1"} />;
}
