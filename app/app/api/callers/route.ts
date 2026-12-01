// GET /api/callers — pseudonymised caller registry with consent + retention (DPDP Act 2023).
// Read-only. Account numbers are masked to the last 4 here, exactly as on /users; raw identities
// never leave Kosha core banking.
import { json } from "@/lib/api";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const s = getStore();
  await s.ready;
  const [callers, accounts] = await Promise.all([s.sessions.callers(), s.kosha.accounts()]);
  const rows = callers.map((c) => {
    const acct = accounts.find((a) => a.accountId === c.accountId);
    return {
      callerId: c.callerId,
      region: c.region,
      lang: c.lang,
      phone: c.phone,
      consent: c.consent,
      consentAt: c.consentAt,
      retentionDays: c.retentionDays,
      firstSeen: c.firstSeen,
      accountMasked: c.accountId ? `KF-••••${c.accountId.slice(-4)}` : null,
      product: acct?.product ?? null,
    };
  });
  return json({ callers: rows, now: Date.now() });
}
