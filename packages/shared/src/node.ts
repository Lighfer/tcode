/**
 * Node-only shared utilities.
 *
 * This subpath must not be imported by renderer/browser bundles.
 */
export { acquireFileLock } from "./node/atomicFileLock.js";
export {
  GEN_UI_OUTPUT_ROOT_ENV,
  GEN_UI_OUTPUT_DIRECTORY,
  getGenUiOutputDirectory,
} from "./node/genUiPaths.js";
export { scanOfficialPluginCacheRoots } from "./node/officialPluginCache.js";
export {
  computeInstalledPluginIntegrity,
  INSTALLED_INTEGRITY_VERSION,
  partitionInstalledRecords,
  partitionInstalledRecordsAsync,
  sealLegacyRecords,
  type RejectedRecord,
} from "./node/installedPluginIntegrity.js";
export {
  migrateUserSubagentMarkdown,
  migrateSubagentStateFile,
} from "./node/subagentMarkdownMigration.js";
export {
  atomicWritePrivateTextFile,
  renameWithRetry,
  backupCorruptFile,
  withFileLock,
  withCredentialFileRead,
  withCredentialFileMutation,
  captureCredentialFileGuard,
  type CredentialFileGuard,
  type SharedFileLockOptions,
} from "./node/privateFilePersistence.js";
export {
  createNodeSelfResourceSampler,
  NODE_SELF_RESOURCE_SAMPLE_INTERVAL_MS,
  type NodeSelfResourceSampler,
  type NodeSelfResourceSamplerOptions,
} from "./node/nodeSelfResourceTelemetry.js";
export {
  resolveHubSkillContent,
  applyHubSkillRuntimeEnv,
  hubSkillIdentityPath,
} from "./node/hubSkillRuntime.js";

export * from "./node/networkCapture.js";
export { resolveAdditionalDirectoryNamespaces } from "./node/additionalDirectoryNamespaces.js";
export { deriveSessionCreationId } from "./node/sessionCreationId.js";
export { getAgentUserInstructionsFilePath } from "./node/userInstructionsPath.js";
export {
  hasLegacyOfficeSkillDisabledPath,
  type OfficialOfficeSkillPath,
} from "./node/officeSkillCompatibility.js";
