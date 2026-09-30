import { buildRuntimeTCodeApiUrl } from "@tcode/shared";

export const TCODE_CLIENT_SCENES_URL = buildRuntimeTCodeApiUrl(
  process.env,
  "/api/v1/client/scenes",
);
