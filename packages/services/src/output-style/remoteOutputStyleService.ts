import type { IOutputStyleService } from "./outputStyle.js";
import { readOutputStyleFileForImport } from "./outputStyleService.js";

/** 远端拥有样式和选择；桌面只为用户明确选择的文件提供只读导入。 */
export function createRemoteOutputStyleService(target: IOutputStyleService): IOutputStyleService {
  return {
    onDidChange: target.onDidChange,
    listStyles: () => target.listStyles(),
    getActiveStyle: () => target.getActiveStyle(),
    resolveActiveStyle: () => target.resolveActiveStyle(),
    getUserStylesDirectory: () => target.getUserStylesDirectory(),
    addStyle: (params) => target.addStyle(params),
    updateStyle: (params) => target.updateStyle(params),
    deleteStyle: (params) => target.deleteStyle(params),
    setActiveStyle: (params) => target.setActiveStyle(params),
    importStyleContent: (params) => target.importStyleContent(params),
    importStyle: async ({ path }) =>
      target.importStyleContent(await readOutputStyleFileForImport(path)),
  };
}
