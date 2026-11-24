// Fallback typing for the voice agent's component. TypeScript only consults ambient module
// declarations when real module resolution fails, so the actual file's types win once it exists.
declare module "@/components/voice/VoiceConsole" {
  import type { JSX } from "react";
  export function VoiceConsole(props: { agent: "command" | "sahayak" }): JSX.Element;
  const _default: typeof VoiceConsole;
  export default _default;
}
