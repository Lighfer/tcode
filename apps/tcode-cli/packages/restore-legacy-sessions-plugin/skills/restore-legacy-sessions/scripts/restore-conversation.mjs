#!/usr/bin/env node
/**
 * Restore a single legacy ACP-era conversation snapshot into the new TCode stores.
 *
 * Usage:
 *   restore-conversation.mjs --snapshot <path> [--task-index <path>] [--cli-db <path>]
 *
 * Options:
 *   --snapshot <path>   Path to the legacy snapshot JSON file (required)
 *   --task-index <path> Task index sqlite path. Default: ~/.tcode/v2/tasks-index.sqlite
 *   --cli-db <path>     New TCode session sqlite path. Default: ~/.tcode/cli/db/db.sqlite
 *   --dry-run           Print what would be done without writing
 */

import {optionalString,optionalNumber,removeUndefined} from "./restore-message-parts.mjs";
import {assertRestoreTargetEditable,writeTaskIndex,writeSession,writeMessages} from "./restore-store-writes.mjs";

import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

const originalEmitWarning = process.emitWarning;
process.emitWarning = function filterSqliteExperimentalWarning(warning, ...args) {
  if (String(warning).includes("SQLite is an experimental feature")) return;
  return originalEmitWarning.call(process, warning, ...args);
};
const { DatabaseSync } = await import("node:sqlite");
process.emitWarning = originalEmitWarning;

const TCODE_PROVIDER = "glm";
const defaultTaskIndexPath = join(homedir(), ".tcode", "v2", "tasks-index.sqlite");
const defaultCliDbPath = join(homedir(), ".tcode", "cli", "db", "db.sqlite");

function parseArgs(argv) {
  const args = {
    snapshot: null,
    taskIndexPath: defaultTaskIndexPath,
    cliDbPath: defaultCliDbPath,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const item = argv[i];
    if (item === "--dry-run") {
      args.dryRun = true;
      continue;
    }

    const next = argv[++i];
    if (!next) throw new Error(`Missing value for ${item}`);
    if (item === "--snapshot") args.snapshot = next;
    else if (item === "--task-index") args.taskIndexPath = next;
    else if (item === "--cli-db") args.cliDbPath = next;
    else throw new Error(`Unknown option: ${item}`);
  }

  if (!args.snapshot) throw new Error("--snapshot is required");
  if (!existsSync(args.snapshot)) throw new Error(`Snapshot not found: ${args.snapshot}`);
  return args;
}

function ensureExistingDb(path, label) {
  if (!existsSync(path)) throw new Error(`${label} not found: ${path}`);
  const stat = statSync(path);
  if (!stat.isFile() || stat.size === 0) {
    throw new Error(`${label} is not a populated sqlite file: ${path}`);
  }
}

function backupDb(path) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = `${path}.bak-${stamp}`;
  // SQLite的已提交内容可能仍在WAL，不能只复制主文件制造不可恢复备份。
  const source = new DatabaseSync(path);
  try { source.prepare("VACUUM INTO ?").run(backupPath); } finally { source.close(); }
  return backupPath;
}

function projectIdFromPath(workspacePath) {
  // 保持和现有 CLI session project_id 约定一致。
  return "proj_" + workspacePath.replace(/^\//, "").replace(/\//g, "-");
}

function workspaceKey(workspacePath, workspaceIdentity) {
  return (workspaceIdentity || "").trim() || workspacePath;
}

function buildRestorePlan(snapshotPath) {
  const raw = JSON.parse(readFileSync(snapshotPath, "utf8"));
  const meta = raw.meta || {};
  const messages = Array.isArray(raw.messages) ? raw.messages : [];

  const legacyTaskId = String(meta.taskId || basename(snapshotPath, ".json"));
  const acpSessionId = optionalString(meta.acpSessionId) || "";
  const restoredTaskId = acpSessionId || legacyTaskId;
  const workspacePath = optionalString(meta.workspacePath) || "";
  if (!workspacePath) {
    throw new Error(`Snapshot has no workspacePath: ${snapshotPath}`);
  }

  const workspaceIdentity = optionalString(meta.workspaceIdentity) || "";
  const workspaceHash = basename(dirname(snapshotPath));
  const sourceProvider = optionalString(meta.provider) || "unknown";
  const title = optionalString(meta.title) || "Untitled session";
  const mode = optionalString(meta.mode) || "build";
  const model = optionalString(meta.model) || "";
  const traceId = optionalString(meta.traceId) || `tcode-${restoredTaskId}`;
  const createdAt = optionalNumber(meta.createdAt) ?? Date.now();
  const updatedAt = optionalNumber(meta.updatedAt) ?? createdAt;

  // 旧 ACP provider 只代表来源。恢复后的新 TCode 任务必须按 glm 写入，否则任务列表会被过滤掉。
  const normalizedMeta = removeUndefined({
    ...meta,
    taskId: restoredTaskId,
    traceId,
    title,
    workspacePath,
    workspaceIdentity: workspaceIdentity || undefined,
    createdAt,
    updatedAt,
    mode,
    model: model || undefined,
    thoughtLevel: optionalString(meta.thoughtLevel),
    runtimeEpoch: optionalNumber(meta.runtimeEpoch),
    provider: TCODE_PROVIDER,
    legacyTaskId,
    restoredTaskId,
    workspaceHash,
    messageCount: messages.length,
    migrationSource: undefined,
  });

  return {
    snapshotPath,
    raw,
    meta,
    messages,
    legacyTaskId,
    restoredTaskId,
    workspacePath,
    workspaceIdentity,
    workspaceHash,
    workspaceKey: workspaceKey(workspacePath, workspaceIdentity),
    projectId: projectIdFromPath(workspacePath),
    sourceProvider,
    title,
    mode,
    model,
    traceId,
    createdAt,
    updatedAt,
    searchableText: messages.map((message) => String(message.content || "")).join("\n"),
    metaJson: JSON.stringify(normalizedMeta),
  };
}

function printPlan(plan, dryRun) {
  console.log("=== Restoring conversation ===");
  console.log(`  Title:          ${plan.title}`);
  console.log(`  SourceProvider: ${plan.sourceProvider}`);
  console.log(`  RuntimeProvider: ${TCODE_PROVIDER}`);
  console.log(`  Model:          ${plan.model}`);
  console.log(`  Workspace:      ${plan.workspacePath}`);
  console.log(`  Messages:       ${plan.messages.length}`);
  console.log(`  restoredTaskId: ${plan.restoredTaskId}`);
  console.log(`  legacyTaskId:   ${plan.legacyTaskId}`);
  console.log(`  workspaceHash:  ${plan.workspaceHash}`);
  console.log("  migrationSource: <empty>");
  console.log(`  Dry run:        ${dryRun}`);
  console.log();
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const plan = buildRestorePlan(args.snapshot);
  printPlan(plan, args.dryRun);

  if (args.dryRun) {
    console.log("Dry run mode: no writes performed.");
    return;
  }

  ensureExistingDb(args.taskIndexPath, "Task index");
  ensureExistingDb(args.cliDbPath, "CLI DB");
  const taskBackupPath = backupDb(args.taskIndexPath);
  const cliBackupPath = backupDb(args.cliDbPath);
  console.log(`Backed up task index: ${taskBackupPath}`);
  console.log(`Backed up CLI DB:     ${cliBackupPath}`);

  const taskDb = new DatabaseSync(args.taskIndexPath);
  const cliDb = new DatabaseSync(args.cliDbPath);
  let taskInTx = false;
  let cliInTx = false;

  try {
    taskDb.exec("BEGIN IMMEDIATE");
    taskInTx = true;
    cliDb.exec("BEGIN IMMEDIATE");
    cliInTx = true;

    assertRestoreTargetEditable(taskDb, cliDb, plan);
    console.log("[1/2] Writing task index...");
    writeTaskIndex(taskDb, plan);
    console.log(`  tasks row ready: ${plan.restoredTaskId}`);

    console.log("[2/2] Writing CLI session DB...");
    writeSession(cliDb, plan);
    const writeResult = writeMessages(cliDb, plan);
    console.log(`  message rows ready: ${writeResult.messageCount}`);
    console.log(`  part rows ready:    ${writeResult.partCount}`);

    taskDb.exec("COMMIT");
    taskInTx = false;
    cliDb.exec("COMMIT");
    cliInTx = false;

    console.log();
    console.log("=== Restore complete ===");
  } catch (error) {
    if (taskInTx) {
      try {
        taskDb.exec("ROLLBACK");
      } catch {}
    }
    if (cliInTx) {
      try {
        cliDb.exec("ROLLBACK");
      } catch {}
    }
    console.error("Restore failed:", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    taskDb.close();
    cliDb.close();
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
