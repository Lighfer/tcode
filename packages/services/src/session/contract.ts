/** 项目存储复用现有索引解码和数据库连接，不另行维护任务事实。 */
export { TaskIndexRepo, rowToMeta, type TaskIndexRow } from "./taskIndexRepo.js";

/** 原远端服务与项目组织共用相同的历史主键解析。 */
export { resolveRemoteTaskStorageRef } from "./remoteTaskIdentity.js";
