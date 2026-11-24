/**
 * 沙箱安全：vm.createContext 求值单元的隔离契约。
 */

import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { InMemoryJournalStore, type RunSettlement } from "@tcode/dynamic-workflow";
import { CELL_STREAMS_BOOTSTRAP } from "../src/child-cell-streams.js";
import { childMain } from "../src/child-source.js";
import { runWorkflowScript } from "../src/index.js";
import { AutoDriver } from "./auto-driver.js";
import { TEST_CWD } from "./helpers.js";

/** 直接投喂手写 lowered 体（自由标识符仅 `__host`），返回结算。 */
async function runLowered(lowered: string): Promise<RunSettlement> {
  const journal = new InMemoryJournalStore();
  const driver = new AutoDriver(journal);
  return runWorkflowScript({
    cwd: TEST_CWD,
    lowered,
    caps: { maxConcurrency: 4 },
    askSpecs: new Map(),
    validate: () => [],
    makeDriver: (sink) => {
      driver.attach(sink);
      return driver;
    },
    timeoutMs: 15000,
  });
}

/** 便捷：跑一个直接 return 表达式的沙箱体，取回 artifact。 */
async function evalInSandbox(expr: string): Promise<unknown> {
  const settlement = await runLowered(`return ${expr};`);
  expect(settlement.status).toBe("completed");
  return (settlement as { status: "completed"; artifact: unknown }).artifact;
}

describe("sandbox security — Node globals are absent", () => {
  it("process / fetch / require / globalThis.process are undefined", async () => {
    expect(await evalInSandbox("typeof process")).toBe("undefined");
    expect(await evalInSandbox("typeof fetch")).toBe("undefined");
    expect(await evalInSandbox("typeof require")).toBe("undefined");
    expect(await evalInSandbox("typeof globalThis.process")).toBe("undefined");
    expect(await evalInSandbox("typeof Buffer")).toBe("undefined");
    expect(await evalInSandbox("typeof global")).toBe("undefined");
  });

  it("ES intrinsics are present (curated globals, not a stripped realm)", async () => {
    expect(await evalInSandbox("typeof JSON")).toBe("object");
    expect(await evalInSandbox("typeof Promise")).toBe("function");
    expect(await evalInSandbox("Array.isArray([1,2])")).toBe(true);
  });
});

describe("sandbox security — dynamic import throws", () => {
  it("import() rejects with ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING", async () => {
    const result = await evalInSandbox(
      '(await (async () => { try { await import("node:fs"); return "NO-THROW"; } catch (e) { return String(e && (e.code || e.name)); } })())',
    );
    expect(result).toContain("ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING");
  });
});

describe("sandbox security — runtime nondeterminism bans (belt)", () => {
  it("Date.now() throws", async () => {
    expect(
      await evalInSandbox(
        '(() => { try { Date.now(); return "NO"; } catch (e) { return e.message; } })()',
      ),
    ).toContain("Date.now()");
  });

  it("argless new Date() throws; new Date(ms) is allowed", async () => {
    expect(
      await evalInSandbox(
        '(() => { try { new Date(); return "NO"; } catch (e) { return e.message; } })()',
      ),
    ).toContain("argless new Date()");
    expect(await evalInSandbox("new Date(0).getTime()")).toBe(0);
  });

  it("Math.random() throws", async () => {
    expect(
      await evalInSandbox(
        '(() => { try { Math.random(); return "NO"; } catch (e) { return e.message; } })()',
      ),
    ).toContain("Math.random()");
  });
});

describe("sandbox security — eval binds to the same curated globals", () => {
  it('eval("process") sees undefined; eval("Date.now()") throws', async () => {
    expect(await evalInSandbox('eval("typeof process")')).toBe("undefined");
    expect(
      await evalInSandbox(
        '(() => { try { eval("Date.now()"); return "NO"; } catch (e) { return "THREW"; } })()',
      ),
    ).toBe("THREW");
  });
});

describe("sandbox security — realm boundary: no outer-realm function reaches the script", () => {
  const FOREIGN =
    "(v) => (typeof v === 'function' || (typeof v === 'object' && v !== null)) && v.constructor !== undefined && v.constructor.constructor !== Function";

  it("the global object does not inherit from the outer realm", async () => {
    expect(
      await evalInSandbox(
        '(() => { try { return typeof globalThis.constructor.constructor("return process")(); } catch (e) { return "blocked"; } })()',
      ),
    ).toBe("blocked");
  });

  it("the transport functions are not reachable from the script", async () => {
    expect(await evalInSandbox("[typeof globalThis.__send, typeof globalThis.__finish]")).toEqual([
      "undefined",
      "undefined",
    ]);
  });

  it("no global and no __host member is an outer-realm value", async () => {
    const foreign = await evalInSandbox(
      `(() => {
        const foreign = ${FOREIGN};
        const hits = [];
        for (const k of Object.getOwnPropertyNames(globalThis)) {
          let v; try { v = globalThis[k]; } catch (e) { continue; }
          if (foreign(v)) hits.push(k);
        }
        for (const k of Object.keys(__host)) if (foreign(__host[k])) hits.push("__host." + k);
        return hits;
      })()`,
    );
    expect(foreign).toEqual([]);
  });

  it("a failing transport call throws a context-native error (non-string payload)", async () => {
    const result = await evalInSandbox(
      `(() => { const foreign = ${FOREIGN}; try { __emitLine(Symbol("x")); return "no-throw"; } catch (e) { return foreign(e) ? "FOREIGN" : "native"; } })()`,
    );
    expect(result).not.toBe("FOREIGN");
  });

  it("the outer realm never calls a function the script swapped in", async () => {
    const result = await evalInSandbox(
      `await (async () => {
        const foreign = ${FOREIGN};
        const seen = [];
        globalThis.__deliver = function () { seen.push(foreign(this) ? "FOREIGN-this" : "called"); };
        globalThis.__checkStalled = function () { seen.push(foreign(this) ? "FOREIGN-this" : "called"); return false; };
        const paths = await __host.worldRead("world-read#1", "glob", ["*"]);
        return { paths, seen };
      })()`,
    );
    expect(result).toEqual({ paths: [], seen: [] });
  });

  it("the outer realm never calls then() on a cell promise", async () => {
    const result = await evalInSandbox(
      `await (async () => {
        const foreign = ${FOREIGN};
        const origThen = Promise.prototype.then;
        let leaked = "none";
        Promise.prototype.then = function (a, b) {
          if (foreign(a) || foreign(b)) leaked = "host";
          return origThen.call(this, a, b);
        };
        await null;
        await __host.worldRead("world-read#1", "glob", ["*"]);
        Promise.prototype.then = origThen;
        return leaked;
      })()`,
    );
    expect(result).toBe("none");
  });
});

describe("sandbox security — realm boundary: stack overflow at the transport", () => {
  it("a stack overflow on entry to the transport throws a context-native error", async () => {
    const lines: string[] = [];
    await childMain({
      vm,
      createInterface,
      stdin: new PassThrough(),
      stdout: {
        write: (chunk: string) => lines.push(chunk),
      },
      streamsBootstrap: CELL_STREAMS_BOOTSTRAP,
      payload: {
        maxOldSpaceSizeMb: 256,
        run: { id: "run" },
        lowered: `
          const foreign = (v) => (typeof v === "function" || (typeof v === "object" && v !== null)) && v.constructor !== undefined && v.constructor.constructor !== Function;
          const line = JSON.stringify({ kind: "event", type: "log", message: "probe" });
          let probes = 0;
          let hits = 0;
          let transportThrows = 0;
          function dive() {
            try { dive(); } catch (e) {
              if (foreign(e)) hits++;
              if (probes >= 64) return;
              probes++;
              try { __emitLine(line); } catch (e2) { transportThrows++; if (foreign(e2)) hits++; }
              throw e;
            }
          }
          dive();
          return { probes, hits, transportThrows };`,
      },
    });
    const complete = JSON.parse(lines.at(-1) ?? "null") as {
      kind: string;
      ok: boolean;
      value: unknown;
    };
    expect(complete).toMatchObject({ kind: "complete", ok: true });
    const value = complete.value as { probes: number; hits: number; transportThrows: number };
    expect(value.probes).toBe(64);
    expect(value.transportThrows).toBeGreaterThan(0);
    expect(value.hits).toBe(0);
  });
});
