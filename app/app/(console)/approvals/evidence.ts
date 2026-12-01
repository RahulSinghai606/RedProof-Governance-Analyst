"use client";
// Evidence-pack download that carries the console role header, so the ledger's evidence.export
// entry names the signed-in actor (a plain <a href> would be attributed to the default role).
import { api } from "@/lib/client";

export async function downloadEvidencePack(sessionId?: string) {
  const url = sessionId ? `/api/audit/export?session=${encodeURIComponent(sessionId)}` : "/api/audit/export";
  const pack = await api<{ id: string; events: unknown[]; chain: { verified: boolean } }>(url);
  const blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = `${pack.id.toLowerCase()}-kosha-sahayak.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
  return pack;
}
