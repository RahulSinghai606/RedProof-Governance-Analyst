// GET /api/policies — versioned guardrail policy set (rules with 24h hit counts, PII classes, versions) + control mapping.
import { json } from "@/lib/api";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const s = getStore();
  await s.ready;
  return json({ ...s.policies(), controls: s.controls() });
}
