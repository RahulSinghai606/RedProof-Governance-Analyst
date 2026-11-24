// GET /api/simulate — scenario catalogue.  POST /api/simulate { scenario } — start a scripted (simulated) caller.
// Sessions are tagged "sim-scn-*" and flow through the same bus, store, approvals and ledger as real calls.
import { body, json } from "@/lib/api";
import { getStore } from "@/lib/store";
import { runScenario, SCENARIOS } from "@/lib/sim";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return json({ scenarios: SCENARIOS });
}

export async function POST(req: Request) {
  const b = await body<{ scenario: string }>(req);
  const store = getStore();
  await store.ready;
  const r = await runScenario(store, b.scenario ?? "");
  if (!r) return json({ error: "unknown scenario" }, { status: 400 });
  return json({ ...r, source: "simulated" }, { status: 201 });
}
