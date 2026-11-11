import type { IProjectService } from "@tcode/services";
import type { WorkspacePurpose } from "@tcode/shared";

/** 项目服务在同一目录属于多个明确创建的项目时返回的错误。 */
const AMBIGUOUS_EXISTING_ROOT_ERROR = "project.ambiguous-existing-root";

/** 判断冷启动传入的目录是否需要走目录入口的项目接纳。 */
interface InitialWorkspaceAdmissionInput {
  isDesktop: boolean;
  initialWorkspaceAbsPath?: string;
  initialWorkspacePurpose?: WorkspacePurpose;
  initialWorkspaceIdentity?: string;
  initialTaskId?: string;
  /** 当前导航是否为同一 Renderer 的刷新；刷新要保留当前会话，不重新打开目录。 */
  isRendererReload: boolean;
}

/**
 * 冷启动目录是否需要像运行中的“打开文件夹”一样接纳为项目。
 *
 * 主进程只在显式的 `--open-workspace` 或 deep link 启动时注入 project 用途的目录；
 * 首次启动的 conversation 主目录、远端目录、带 taskId 的启动和 Renderer 刷新都保持原路径，
 * 避免为它们凭空创建项目。
 */
export function shouldAdmitInitialWorkspace(input: InitialWorkspaceAdmissionInput): boolean {
  return Boolean(
    input.isDesktop &&
    input.initialWorkspaceAbsPath &&
    input.initialWorkspacePurpose === "project" &&
    !input.initialWorkspaceIdentity &&
    !input.initialTaskId &&
    !input.isRendererReload,
  );
}

/**
 * 让项目服务按目录查找或新建项目，查找与新建在 Host 的同一写事务里完成。
 *
 * @returns 项目 ID；同一目录属于多个项目时返回 null，调用方仍打开目录但任务保持未归类，
 * 不替用户选择项目；没有项目服务时返回 undefined，沿用调用方原有的归属。
 * @throws 目录不存在、不是目录等其他失败原样抛出，由调用方记录。
 */
export async function admitWorkspaceProject(
  projects: Pick<IProjectService, "saveProject"> | undefined,
  workspacePath: string,
): Promise<string | null | undefined> {
  if (!projects) {
    return undefined;
  }

  try {
    return (await projects.saveProject({ roots: [workspacePath], reuseExistingRoot: true })).id;
  } catch (error) {
    if (!(error instanceof Error) || error.message !== AMBIGUOUS_EXISTING_ROOT_ERROR) {
      throw error;
    }

    return null;
  }
}
