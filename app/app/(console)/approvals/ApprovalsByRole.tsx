"use client";
// /approvals: Risk Officer and ML Engineer keep the live queue; the Auditor gets a read-only decision register.
import { useApp } from "@/components/providers";
import { ApprovalsClient } from "./ApprovalsClient";
import { AuditorApprovals, type AuditorApprovalsData } from "./AuditorApprovals";

export function ApprovalsByRole({ initial }: { initial: AuditorApprovalsData }) {
  const { role } = useApp();
  if (role === "auditor") return <AuditorApprovals initial={initial} />;
  return <ApprovalsClient initial={initial} />;
}
