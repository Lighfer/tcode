import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IServiceAccessor } from "@tcode/services";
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
});
