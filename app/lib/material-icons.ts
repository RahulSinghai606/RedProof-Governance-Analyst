// Material Symbols Rounded names used anywhere in the app. The font is subset to exactly
// these glyphs (Google Fonts `icon_names`), so ADD A NAME HERE before using a new icon.
export const MATERIAL_ICONS = [
  "account_circle", "add", "analytics", "arrow_back", "arrow_forward", "arrow_outward", "auto_awesome",
  "bolt", "call", "call_end", "check", "check_circle", "chevron_left", "chevron_right", "close",
  "content_copy", "dark_mode", "dashboard", "database", "description", "download", "error", "expand_more",
  "fact_check", "filter_list", "flag", "gavel", "graphic_eq", "group", "help", "history", "hub",
  "info", "keyboard_command_key", "language", "light_mode", "link", "lock", "login", "logout", "mic",
  "mic_off", "monitoring", "more_vert", "notifications", "open_in_new", "pause", "person", "play_arrow",
  "policy", "radar", "refresh", "rule", "search", "security", "settings", "shield", "shield_person",
  "speed", "stop", "support_agent", "swap_horiz", "target", "timer", "tune", "verified", "verified_user",
  "visibility", "voice_selection", "warning", "workspace_premium",
  "build", "confirmation_number", "memory", "tag", "translate",
] as const;
export type MaterialIconName = (typeof MATERIAL_ICONS)[number];

export const materialIconsHref = () =>
  `https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,300..600,0..1,0&icon_names=${[...MATERIAL_ICONS].sort().join(",")}&display=block`;
