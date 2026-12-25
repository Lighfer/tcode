import assert from "node:assert/strict";
import test from "node:test";
import { readWorld } from "../src/engine/engine-world.js";
import { WorkflowError } from "../src/engine/errors.js";

function createFakeState(declared: readonly string[]) {
  let failure: WorkflowError | undefined;
  const journalRows: Array<Record<string, unknown>> = [];
  const events: Array<Record<string, unknown>> = [];
  let driverCalls = 0;
  let closedImports = 0;
  const state = {
    isRunSettled: () => failure !== undefined,
    runError: () => failure,
    failRun: (error: WorkflowError) => {
      failure = error;
    },
    nextOrdinal: () => journalRows.length + 1,
    worldRunCommands: () => new Set(declared),
    journal: {
      getNode: () => undefined,
      putNode: (row: Record<string, unknown>) => journalRows.push(row),
    },
    record: (event: Record<string, unknown>) => events.push(event),
    importClosed: () => closedImports > 0,
    importedWorld: { take: () => undefined },
    closeImport: () => {
      closedImports += 1;
    },
    driver: {
      executeWorldRead: async (op: string, args: unknown[]) => {
        driverCalls += 1;
        return { op, args };
      },
    },
    holdForReplay: {},
  };
  return {
    state: state as never,
    journalRows,
    events,
    failure: () => failure,
    driverCalls: () => driverCalls,
    closedImports: () => closedImports,
  };
}

test("world.run 未声明或非字符串命令在 journal、事件与 driver 之前被拒绝", async () => {
  const fake = createFakeState(["ls", "git status"]);
  for (const args of [["rm -rf /"], ["ls"], [{ command: "ls" }], [42]]) {
    const error = await readWorld(fake.state, "site@1", "run", args).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    assert.ok(error instanceof WorkflowError);
    assert.equal(error.code, "UndeclaredWorldRun");
    assert.equal(fake.failure()?.code, "UndeclaredWorldRun");
  }
  assert.equal(fake.driverCalls(), 0);
  assert.equal(fake.journalRows.length, 0);
  assert.equal(fake.events.length, 0);
  assert.equal(fake.closedImports(), 0);
});

test("已声明的 world.run 才进入导入缓存关门、journal 与 driver", async () => {
  const fake = createFakeState(["ls"]);
  const result = await readWorld(fake.state, "site@1", "run", ["ls"]);
  assert.deepEqual(result, { op: "run", args: ["ls"] });
  assert.equal(fake.driverCalls(), 1);
  assert.equal(fake.closedImports(), 1);
  assert.equal(
    fake.journalRows.every((row) => row.kind === "world-run"),
    true,
  );
  assert.equal(fake.journalRows.at(-1)?.status, "completed");
});
