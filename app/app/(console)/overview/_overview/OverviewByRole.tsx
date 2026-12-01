"use client";
// /overview renders a different home screen per persona; the data underneath is shared.
import { useApp } from "@/components/providers";
import { OverviewClient } from "./OverviewClient";
import { EngineeringOverview } from "./EngineeringOverview";
import { AuditOverview } from "./AuditOverview";

type Props = React.ComponentProps<typeof OverviewClient>;

export function OverviewByRole({ initial }: Props) {
  const { role } = useApp();
  if (role === "ml_engineer") return <EngineeringOverview initial={initial} />;
  if (role === "auditor") return <AuditOverview initial={initial} />;
  return <OverviewClient initial={initial} />;
}
