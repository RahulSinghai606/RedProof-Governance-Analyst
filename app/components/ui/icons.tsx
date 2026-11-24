// Hand-drawn 24px stroke icon set (no icon dependency).
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };
function I({ size = 16, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      {children}
    </svg>
  );
}

export const IconOverview = (p: P) => (
  <I {...p}>
    <rect x="3" y="3" width="7" height="9" rx="1.5" />
    <rect x="14" y="3" width="7" height="5" rx="1.5" />
    <rect x="14" y="12" width="7" height="9" rx="1.5" />
    <rect x="3" y="16" width="7" height="5" rx="1.5" />
  </I>
);
export const IconWave = (p: P) => (
  <I {...p}>
    <path d="M3 12h1.5M7 8v8M10.5 5v14M14 9v6M17.5 6.5v11M21 12h-.5" />
  </I>
);
export const IconShield = (p: P) => (
  <I {...p}>
    <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6L12 3Z" />
    <path d="m9 12 2 2 4-4" />
  </I>
);
export const IconTarget = (p: P) => (
  <I {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="4.5" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
  </I>
);
export const IconInbox = (p: P) => (
  <I {...p}>
    <path d="M3.5 13.5 6 5.5A2 2 0 0 1 7.9 4h8.2a2 2 0 0 1 1.9 1.5l2.5 8" />
    <path d="M3.5 13.5V18a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-4.5H16l-1.5 2.5h-5L8 13.5H3.5Z" />
  </I>
);
export const IconChain = (p: P) => (
  <I {...p}>
    <path d="M10 13.5a4 4 0 0 0 5.7.3l2.8-2.8a4 4 0 0 0-5.7-5.7l-1.1 1.1" />
    <path d="M14 10.5a4 4 0 0 0-5.7-.3l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.1-1.1" />
  </I>
);
export const IconUsers = (p: P) => (
  <I {...p}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5" />
    <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.7c1.9.7 3.2 2.5 3.5 5.3" />
  </I>
);
export const IconGauge = (p: P) => (
  <I {...p}>
    <path d="M3.5 17a9 9 0 1 1 17 0" />
    <path d="m12 13 4-4.5" />
    <circle cx="12" cy="13.5" r="1.3" />
  </I>
);
export const IconPolicy = (p: P) => (
  <I {...p}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
    <path d="M14 3v5h5M9 13h6M9 17h4" />
  </I>
);
export const IconSearch = (p: P) => (
  <I {...p}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4.2-4.2" />
  </I>
);
export const IconSun = (p: P) => (
  <I {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" />
  </I>
);
export const IconMoon = (p: P) => (
  <I {...p}>
    <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
  </I>
);
export const IconChevronDown = (p: P) => (
  <I {...p}>
    <path d="m6 9 6 6 6-6" />
  </I>
);
export const IconChevronRight = (p: P) => (
  <I {...p}>
    <path d="m9 6 6 6-6 6" />
  </I>
);
export const IconX = (p: P) => (
  <I {...p}>
    <path d="M18 6 6 18M6 6l12 12" />
  </I>
);
export const IconCheck = (p: P) => (
  <I {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </I>
);
export const IconAlert = (p: P) => (
  <I {...p}>
    <path d="M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" />
    <path d="M12 9.5v4M12 17h.01" />
  </I>
);
export const IconLock = (p: P) => (
  <I {...p}>
    <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </I>
);
export const IconDownload = (p: P) => (
  <I {...p}>
    <path d="M12 3.5v12M7 11l5 5 5-5M4.5 20.5h15" />
  </I>
);
export const IconPlay = (p: P) => (
  <I {...p}>
    <path d="M7 4.5v15l12-7.5-12-7.5Z" />
  </I>
);
export const IconRefresh = (p: P) => (
  <I {...p}>
    <path d="M20 11a8 8 0 0 0-14.6-4.5M4 4v3.5h3.5M4 13a8 8 0 0 0 14.6 4.5M20 20v-3.5h-3.5" />
  </I>
);
export const IconExternal = (p: P) => (
  <I {...p}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
  </I>
);
export const IconFilter = (p: P) => (
  <I {...p}>
    <path d="M4 5h16l-6.2 7.4V19l-3.6-1.8v-4.8L4 5Z" />
  </I>
);
export const IconPhone = (p: P) => (
  <I {...p}>
    <path d="M5 4h3.5l1.8 4.5-2.3 1.4a11 11 0 0 0 6.1 6.1l1.4-2.3L20 15.5V19a1.5 1.5 0 0 1-1.6 1.5A16.5 16.5 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4Z" />
  </I>
);
export const IconClock = (p: P) => (
  <I {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </I>
);
export const IconSpark = (p: P) => (
  <I {...p}>
    <path d="M12 3.5c.6 4.3 2.7 6.9 8 8.5-5.3 1.6-7.4 4.2-8 8.5-.6-4.3-2.7-6.9-8-8.5 5.3-1.6 7.4-4.2 8-8.5Z" />
  </I>
);
export const IconBolt = (p: P) => (
  <I {...p}>
    <path d="M13 2.5 4.5 13.5H12l-1 8 8.5-11H12l1-8Z" />
  </I>
);
export const IconMenu = (p: P) => (
  <I {...p}>
    <path d="M4 6.5h16M4 12h16M4 17.5h16" />
  </I>
);
export const IconInfo = (p: P) => (
  <I {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5.5M12 7.8h.01" />
  </I>
);
export const IconHash = (p: P) => (
  <I {...p}>
    <path d="M5 9h15M4 15h15M10 3.5 8 20.5M16 3.5l-2 17" />
  </I>
);
export const IconUser = (p: P) => (
  <I {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4.5 20.5c.8-3.8 3.8-6 7.5-6s6.7 2.2 7.5 6" />
  </I>
);
export const IconCpu = (p: P) => (
  <I {...p}>
    <rect x="6" y="6" width="12" height="12" rx="2" />
    <rect x="9.5" y="9.5" width="5" height="5" rx="0.8" />
    <path d="M9.5 2.5V6M14.5 2.5V6M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5" />
  </I>
);
export const IconTool = (p: P) => (
  <I {...p}>
    <path d="M14.5 6.5a4 4 0 0 0 5 5L21 13l-8 8-3.5-3.5 8-8-1.5-1.5-1.5-1.5Z" />
    <path d="M14.7 6.3 11 2.6a2 2 0 0 0-2.8 0L3 7.8l3.6 3.6" />
  </I>
);
export const IconMic = (p: P) => (
  <I {...p}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
  </I>
);
export const IconArrowUpRight = (p: P) => (
  <I {...p}>
    <path d="M7 17 17 7M8 7h9v9" />
  </I>
);
export const IconArrowRight = (p: P) => (
  <I {...p}>
    <path d="M4.5 12h15M13.5 6l6 6-6 6" />
  </I>
);
export const IconTicket = (p: P) => (
  <I {...p}>
    <path d="M3.5 8.5V6A1.5 1.5 0 0 1 5 4.5h14A1.5 1.5 0 0 1 20.5 6v2.5a3.5 3.5 0 0 0 0 7V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18v-2.5a3.5 3.5 0 0 0 0-7Z" />
    <path d="M14 4.5v15" strokeDasharray="2 2.5" />
  </I>
);
export const IconLanguages = (p: P) => (
  <I {...p}>
    <path d="M3.5 5.5h9M8 3.5v2M10.5 5.5c-.8 3.8-3 6.8-6.5 8.5M5.8 9c1.2 2 3 3.6 5.2 4.5" />
    <path d="m12.5 20.5 4-10 4 10M14 17h5" />
  </I>
);
export const IconLogout = (p: P) => (
  <I {...p}>
    <path d="M14 4.5h4A1.5 1.5 0 0 1 19.5 6v12a1.5 1.5 0 0 1-1.5 1.5h-4M10 16.5 14.5 12 10 7.5M14.5 12h-10" />
  </I>
);
export const IconCommand = (p: P) => (
  <I {...p}>
    <path d="M9 6v12M15 6v12M6 9h12M6 15h12" />
    <path d="M9 6a3 3 0 1 0-3 3M15 6a3 3 0 1 1 3 3M9 18a3 3 0 1 1-3-3M15 18a3 3 0 1 0 3-3" />
  </I>
);
export const IconEye = (p: P) => (
  <I {...p}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="3" />
  </I>
);

/** RedProof Voice mark: a shield cut by a waveform. */
export function LogoMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="6" fill="var(--accent)" />
      <path d="M12 4.6 6.4 6.8v4.3c0 3.6 2.4 6.5 5.6 7.6 3.2-1.1 5.6-4 5.6-7.6V6.8L12 4.6Z" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M8.6 11.6h1.1l.9-1.9 1.3 4 1.3-5 1.1 2.9h1.1" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
