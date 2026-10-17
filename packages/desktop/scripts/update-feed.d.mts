export const TCODE_RELEASES_URL: string;
export const UPDATE_CHANNEL_BY_RELEASE_CHANNEL: Readonly<{ stable: "latest"; preview: "preview" }>;
export function resolveDesktopUpdateFeed(options: {
  overrideUrl?: string;
  isPackaged?: boolean;
  env?: string;
  releaseChannel?: "stable" | "preview";
}): { provider: "generic"; url: string };
