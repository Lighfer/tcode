import { migrate } from "./runner.js";
import { restore } from "./restore.js";
import type { SqliteMigrationsContract } from "./contract.js";
export const sqliteMigrations: SqliteMigrationsContract = { migrate, restore };
export {
  MigrationChecksumError,
  STORAGE_MIGRATION_COMMAND,
  storageMigrationReportSchema,
} from "./contract.js";
export type {
  MigrationBackup,
  MigrationResult,
  MigrationOptions,
  SqliteMigration,
  SqliteMigrationsContract,
} from "./contract.js";
