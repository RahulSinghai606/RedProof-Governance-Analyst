import type { CSSProperties } from "react";
import type { MaterialIconName } from "@/lib/material-icons";

/** Material Symbols Rounded glyph. `fill` switches to the filled variant (active states). */
export function MIcon({ name, size = 20, fill = false, weight, className, style, title }: { name: MaterialIconName; size?: number; fill?: boolean; weight?: number; className?: string; style?: CSSProperties; title?: string }) {
  return (
    <span
      aria-hidden={title ? undefined : true}
      title={title}
      className={`material-symbols-rounded ${className ?? ""}`}
      style={{ fontSize: size, width: size, height: size, fontVariationSettings: `"FILL" ${fill ? 1 : 0}, "wght" ${weight ?? 400}, "GRAD" 0, "opsz" ${Math.min(48, Math.max(20, size))}`, ...style }}
    >
      {name}
    </span>
  );
}
