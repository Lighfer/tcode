import { net } from "electron";
import {
  buildHelpAppConfigUrl,
  buildTCodeSourceHeadersFromContext,
  createHelpAppConfigReader,
  TCODE_ENV,
} from "@tcode/shared";

export function createDesktopHelpConfigReader(options: {
  resolveEndpointOrigin: () => Promise<string>;
  appVersion: string;
  deviceMid: string;
  /** 当前界面语言，随 X-Client-Language 透传。 */
  getClientLanguage?: () => string;
}) {
  const read = createHelpAppConfigReader({
    fetchImpl: (input, init) => net.fetch(input instanceof URL ? input.toString() : input, init),
  });
  return async () => {
    const endpointOrigin = await options.resolveEndpointOrigin();
    return read(
      buildHelpAppConfigUrl(
        endpointOrigin,
        options.appVersion,
        `${process.platform}-${process.arch}`,
      ),
      buildTCodeSourceHeadersFromContext({
        endpointOrigin,
        appVersion: options.appVersion,
        clientLanguage: options.getClientLanguage?.(),
        deviceMid: options.deviceMid,
        platform: process.platform,
        arch: process.arch,
        releaseChannel: TCODE_ENV,
        sourceTitle: "electron",
      }),
    );
  };
}
