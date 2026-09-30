import type { IPlatformService } from "@tcode/shared";
import type { IntlInstance } from "@/i18n/IntlProvider.js";
import { runExportLogsAction } from "@/lib/exportLogsAction.js";

interface HelpMenuActionHandlers {
  exportLogs: () => void;
}

export function createHelpMenuActionHandlers({
  platform,
  intl,
}: {
  platform: Pick<IPlatformService, "captureWindowScreenshot" | "exportLogs">;
  intl: IntlInstance;
}): HelpMenuActionHandlers {
  return {
    exportLogs: () => {
      void runExportLogsAction(platform, intl);
    },
  };
}
