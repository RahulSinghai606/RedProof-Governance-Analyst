"use client";
import type { OverviewClient } from "./OverviewClient";

export function AuditOverview({ initial }: React.ComponentProps<typeof OverviewClient>) {
  void initial;
  return <div className="t-headline">AuditOverview (in progress)</div>;
}
