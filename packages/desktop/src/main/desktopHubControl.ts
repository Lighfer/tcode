import { BrowserWindow, Notification, ipcMain, net, type IpcMainInvokeEvent } from "electron";
import { release } from "node:os";
import { join } from "node:path";
import { HubClientControlSupervisor, getAppConfigDir } from "@tcode/services/node";
import { HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME } from "@tcode/provider-node";
import { PlatformChannels, type HubMessageInboxEntry } from "@tcode/shared";

let activeControl: HubClientControlSupervisor | undefined;
const hostInboxListeners = new Set<() => void>();
export const readDesktopHubMessageInbox = () => activeControl?.getInbox() ?? Promise.resolve([]);
export const readDesktopHubEndpointOrigin = () =>
  activeControl?.getEndpointOrigin() ?? Promise.resolve(undefined);
export const markDesktopHubMessageRead = (id: string) =>
  activeControl?.markRead(id) ?? Promise.resolve();
export function onDesktopHubInboxChanged(listener: () => void): () => void {
  hostInboxListeners.add(listener);
  return () => hostInboxListeners.delete(listener);
}

/** Main 仅装配安装级控制、系统元信息和通知端口，不持有会话或任务状态。 */
export function createDesktopHubControl(options: {
  readonly resolveEndpointOrigin: () => Promise<string>;
  readonly appVersion: string;
  readonly listWindows: () => readonly BrowserWindow[];
}) {
  const authorized = (event: IpcMainInvokeEvent) =>
    options
      .listWindows()
      .some((window) => !window.isDestroyed() && window.webContents === event.sender);
  const openInbox = (id: string) => {
    const window =
      options.listWindows().find((item) => item.isFocused()) ?? options.listWindows()[0];
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    window.webContents.send(PlatformChannels.OpenHubMessageInbox, id);
  };
  const presentMessage = (message: HubMessageInboxEntry) => {
    if (!Notification.isSupported()) {
      openInbox(message.id);
      return;
    }
    const notification = new Notification({
      title: message.title,
      body: message.body,
      silent: false,
    });
    notification.once("click", () => openInbox(message.id));
    notification.show();
  };
  const configRoot = getAppConfigDir();
  const supervisor = new HubClientControlSupervisor({
    configRoot,
    managedFilePath: join(configRoot, HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME),
    resolveEndpointOrigin: options.resolveEndpointOrigin,
    request: (input, init) => net.fetch(input instanceof URL ? input.toString() : input, init),
    metadata: {
      platform:
        process.platform === "win32" || process.platform === "darwin" ? process.platform : "linux",
      osVersion: release().slice(0, 64),
      architecture: process.arch,
      appVersion: options.appVersion.slice(0, 64),
    },
    presentMessage,
  });
  ipcMain.handle(PlatformChannels.GetHubMessageInbox, (event) =>
    authorized(event) ? supervisor.getInbox() : [],
  );
  activeControl = supervisor;
  ipcMain.handle(PlatformChannels.GetHubEndpointOrigin, (event) =>
    authorized(event) ? supervisor.getEndpointOrigin() : undefined,
  );
  ipcMain.handle(PlatformChannels.MarkHubMessageRead, async (event, id: unknown) => {
    if (
      !authorized(event) ||
      typeof id !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(id)
    )
      return;
    await supervisor.markRead(id);
  });
  const unsubscribe = supervisor.onDidChangeInbox(() => {
    for (const listener of hostInboxListeners) listener();
    for (const window of options.listWindows())
      if (!window.isDestroyed()) window.webContents.send(PlatformChannels.HubMessageInboxChanged);
  });
  supervisor.start();
  return {
    supervisor,
    dispose() {
      unsubscribe();
      supervisor.dispose();
      ipcMain.removeHandler(PlatformChannels.GetHubMessageInbox);
      ipcMain.removeHandler(PlatformChannels.MarkHubMessageRead);
      ipcMain.removeHandler(PlatformChannels.GetHubEndpointOrigin);
      if (activeControl === supervisor) activeControl = undefined;
      return supervisor.disposeAndWait();
    },
  };
}
