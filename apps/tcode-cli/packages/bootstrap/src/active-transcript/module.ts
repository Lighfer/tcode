export const activeTranscriptModule = {
  id: "cli-active-transcript",
  requires: ["shared", "tcode-cli"],
  provides: ["cli-active-transcript"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
