import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IServiceAccessor } from "@tcode/services";
import { InternalChannels } from "@tcode/shared";
import { parseRemoteWorkspaceServicePortMessage } from "./remoteWorkspaceServicePortBridge.js";
import { buildRemoteWorkspaceSessionServices } from "./remoteWorkspaceSessionServices.js";

/** 用带标记的占位对象区分服务来自本机还是远端，合并逻辑只搬运引用，不调用任何方法。 */
function markedServices(tag: string, withProjectService: boolean): IServiceAccessor {
  return {
    settingService: { tag: `${tag}-setting` },
    fileService: { tag: `${tag}-file` },
    ...(withProjectService ? { projectService: { tag: `${tag}-project` } } : {}),
  } as unknown as IServiceAccessor;
}

describe("桌面端远端会话服务合并", () => {
  it("接收端口时只接受当前会话明确的同步声明", () => {
    const { port1, port2 } = new MessageChannel();
    try {
      for (const userConfigSync of [true, undefined, "true"]) {
        const registration = parseRemoteWorkspaceServicePortMessage(
          new MessageEvent("message", {
            data: {
              type: InternalChannels.ScopedServicePort,
              attachmentId: "attachment",
              sessionId: "session",
              target: { kind: "wsl", distro: "Debian" },
              userConfigSync,
            },
            ports: [port1],
          }),
        );
        assert.equal(registration?.port, port1);
        assert.equal(registration?.userConfigSync, userConfigSync === true ? true : undefined);
      }
    } finally {
      port1.close();
      port2.close();
    }
  });

  it("用户配置只交给声明支持的远端，设备记录只保留在本地服务集合", () => {
    const base = {
      ...markedServices("base", true),
      userConfigSyncService: { tag: "local" },
      deviceSyncStateService: { tag: "records" },
    } as unknown as IServiceAccessor;
    const remote = {
      ...markedServices("remote", true),
      userConfigSyncService: { tag: "remote-sync" },
    } as unknown as IServiceAccessor;
    const merged = buildRemoteWorkspaceSessionServices(base, remote);
    assert.equal(merged.userConfigSyncService, remote.userConfigSyncService);
    assert.equal(merged.deviceSyncStateService, undefined);
    const legacy = buildRemoteWorkspaceSessionServices(base, markedServices("old", false));
    assert.equal(legacy.userConfigSyncService, undefined);
    assert.equal(legacy.deviceSyncStateService, undefined);
  });

  it("项目服务取远端连接自己的服务，不使用本机项目服务", () => {
    const base = markedServices("base", true);
    const remote = markedServices("remote", true);

    const merged = buildRemoteWorkspaceSessionServices(base, remote);

    // 回落到本机项目服务时，远端来源会读到本机项目树：本机任务在远端分组下重复出现，
    // 保留目录迁移在本机报 project.remote-migration-only，远端任务进不了侧栏。
    assert.equal(merged.projectService, remote.projectService);
    assert.notEqual(merged.projectService, base.projectService);
  });

  it("旧端没有项目服务时保持缺失，不回落到本机项目服务", () => {
    const base = markedServices("base", true);
    const remote = markedServices("remote", false);

    const merged = buildRemoteWorkspaceSessionServices(base, remote);

    assert.equal(merged.projectService, undefined);
  });

  it("文件服务取远端，设置服务仍取本机", () => {
    const base = markedServices("base", true);
    const remote = markedServices("remote", true);

    const merged = buildRemoteWorkspaceSessionServices(base, remote);

    assert.equal(merged.fileService, remote.fileService);
    assert.equal(merged.settingService, base.settingService);
  });

  it("设备记忆只写所选远端，刷新子智能体和读取记忆也使用同一端", async () => {
    const writes: string[] = [];
    const device = (tag: string) =>
      ({
        ...markedServices(tag, true),
        settingService: {
          update: async ({ memoryEnabled }: { memoryEnabled: boolean }) => {
            writes.push(`${tag}:${memoryEnabled}`);
          },
        },
        subagentsService: { tag },
        memoryService: { tag },
      }) as unknown as IServiceAccessor;
    const base = device("local");
    const remote = device("wsl");
    const merged = buildRemoteWorkspaceSessionServices(base, remote);
    assert.equal(merged.subagentsService, remote.subagentsService);
    assert.equal(merged.memoryService, remote.memoryService);
    assert.equal(merged.deviceSettingService, remote.settingService);
    assert.equal(merged.settingService, base.settingService);
    await merged.deviceSettingService!.update({ memoryEnabled: true });
    assert.deepEqual(writes, ["wsl:true"]);
  });

  it("worktree 创建入口保留 base router，设备清点取远端且旧端缺失时不回落本机", () => {
    const base = {
      ...markedServices("base", true),
      managedWorktreeService: { tag: "base-router" },
      managedWorktreeInventoryService: { tag: "base-inventory" },
    } as unknown as IServiceAccessor;
    const remote = {
      ...markedServices("remote", true),
      managedWorktreeService: { tag: "remote-worktrees" },
      managedWorktreeInventoryService: { tag: "remote-inventory" },
    } as unknown as IServiceAccessor;

    const merged = buildRemoteWorkspaceSessionServices(base, remote);
    assert.deepEqual(merged.managedWorktreeService, { tag: "base-router" });
    assert.deepEqual(merged.managedWorktreeInventoryService, { tag: "remote-inventory" });

    const oldRemote = markedServices("old-remote", true);
    const mergedOld = buildRemoteWorkspaceSessionServices(base, oldRemote);
    assert.deepEqual(mergedOld.managedWorktreeService, { tag: "base-router" });
    assert.equal(mergedOld.managedWorktreeInventoryService, undefined);
  });
});
