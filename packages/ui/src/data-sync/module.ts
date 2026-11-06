/** 同步UI只拥有比较/选择/请求状态；原Host/CLI与文件服务持有被同步事实。 */
export const dataSyncModule = {
  id: "data-sync",
  requires: ["services", "shared", "ui"],
  provides: ["data-sync"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
