import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import type { Locale } from "@tcode/shared";
import {
  buildWindowsOpenFolderRegistryOperations,
  createRegExeRegistry,
  createWindowsOpenFolderMenuController,
  decodeRegExeOutput,
  parseOemCodePage,
  parseRegExportDefaultValue,
  reconcileWindowsOpenFolderContextMenu,
  registerWindowsOpenFolderContextMenu,
  runRegExe,
  unregisterWindowsOpenFolderContextMenu,
  WINDOWS_OPEN_FOLDER_MENU_KEYS,
  type WindowsOpenFolderRegistry,
} from "./desktopWindowsOpenFolderContextMenu.js";

const DIRECTORY_KEY = "HKCU\\Software\\Classes\\Directory\\shell\\TCode.OpenInTCode";
const DRIVE_KEY = "HKCU\\Software\\Classes\\Drive\\shell\\TCode.OpenInTCode";
const EXECUTABLE = "C:\\Program Files\\TCode\\TCode.exe";
const OWN_COMMAND = `"${EXECUTABLE}" --open-workspace "%1"`;

/** 内存注册表：键 → 命令，记录所有调用，便于断言“没有访问注册表”。 */
function createFakeRegistry(initial: Record<string, string> = {}) {
  const commands = new Map(Object.entries(initial));
  const calls: string[] = [];
  const failures = new Map<string, Error>();
  const registry: WindowsOpenFolderRegistry = {
    async add(operations) {
      calls.push(`add:${operations.length}`);
      const failure = failures.get("add");
      if (failure) {
        throw failure;
      }
      for (const operation of operations) {
        const target = operation.args[1];
        if (target?.endsWith("\\command")) {
          commands.set(target.slice(0, -"\\command".length), operation.args[4] ?? "");
        }
      }
    },
    async remove(key) {
      calls.push(`remove:${key}`);
      const failure = failures.get(`remove:${key}`);
      if (failure) {
        throw failure;
      }
      commands.delete(key);
    },
    async readCommand(key) {
      calls.push(`read:${key}`);
      const failure = failures.get(`read:${key}`);
      if (failure) {
        throw failure;
      }
      return commands.get(key) ?? null;
    },
  };
  return { registry, commands, calls, failures };
}

function createFakeLogger() {
  const entries: { level: "info" | "warn"; message: string; detail?: unknown }[] = [];
  return {
    entries,
    info: (message: string, detail?: unknown) => entries.push({ level: "info", message, detail }),
    warn: (message: string, detail?: unknown) => entries.push({ level: "warn", message, detail }),
  };
}

const baseOptions = {
  executablePath: EXECUTABLE,
  argv: [EXECUTABLE],
  isDefaultApp: false,
  locale: "zh-CN" as const,
};

test("注册表操作：Directory 与 Drive 各写入默认值、MUIVerb、Icon 与 command，文案随语言", () => {
  const operations = buildWindowsOpenFolderRegistryOperations({
    executablePath: EXECUTABLE,
    appArgs: [],
    locale: "en-US",
  });

  assert.equal(operations.length, 8);
  for (const key of [DIRECTORY_KEY, DRIVE_KEY]) {
    assert.deepEqual(
      operations
        .filter((operation) => operation.args[1]?.startsWith(key))
        .map((operation) => operation.args),
      [
        ["add", key, "/ve", "/d", "Open in TCode", "/f"],
        ["add", key, "/v", "MUIVerb", "/t", "REG_SZ", "/d", "Open in TCode", "/f"],
        ["add", key, "/v", "Icon", "/t", "REG_SZ", "/d", EXECUTABLE, "/f"],
        ["add", `${key}\\command`, "/ve", "/d", OWN_COMMAND, "/f"],
      ],
    );
  }
});

test("开发态的命令带上应用入口，否则菜单只能启动空 Electron", () => {
  const operations = buildWindowsOpenFolderRegistryOperations({
    executablePath: "C:\\dev\\electron.exe",
    appArgs: ["C:\\work\\desktop"],
    locale: "zh-CN",
  });

  const command = operations.find((operation) => operation.args[1]?.endsWith("\\command"))?.args[4];
  assert.equal(command, '"C:\\dev\\electron.exe" "C:\\work\\desktop" --open-workspace "%1"');
});

test("注册：一次写入八项操作；开发态以 argv[1] 的绝对路径作为应用入口", async () => {
  const fake = createFakeRegistry();

  await registerWindowsOpenFolderContextMenu({
    ...baseOptions,
    executablePath: "C:\\dev\\electron.exe",
    argv: ["C:\\dev\\electron.exe", "."],
    isDefaultApp: true,
    registry: fake.registry,
  });

  assert.deepEqual(fake.calls, ["add:8"]);
  assert.equal(
    fake.commands.get(DIRECTORY_KEY),
    `"C:\\dev\\electron.exe" "${resolve(".")}" --open-workspace "%1"`,
  );
});

test("注册：写入失败时抛出底层错误，不吞掉原因", async () => {
  const fake = createFakeRegistry();
  fake.failures.set("add", new Error("reg.exe add 失败，退出码 1：拒绝访问"));

  await assert.rejects(
    () => registerWindowsOpenFolderContextMenu({ ...baseOptions, registry: fake.registry }),
    { message: "reg.exe add 失败，退出码 1：拒绝访问" },
  );
});

test("注销：两个键都尝试删除；一个失败时另一个仍被删除，并抛出第一个失败", async () => {
  const fake = createFakeRegistry({ [DIRECTORY_KEY]: OWN_COMMAND, [DRIVE_KEY]: OWN_COMMAND });
  fake.failures.set(`remove:${DIRECTORY_KEY}`, new Error("目录键仍存在"));

  await assert.rejects(() => unregisterWindowsOpenFolderContextMenu({ registry: fake.registry }), {
    message: "目录键仍存在",
  });

  assert.deepEqual(fake.calls, [`remove:${DIRECTORY_KEY}`, `remove:${DRIVE_KEY}`]);
  assert.equal(fake.commands.has(DRIVE_KEY), false);
});

test("注销：键本来就不存在视为成功", async () => {
  const fake = createFakeRegistry();

  await unregisterWindowsOpenFolderContextMenu({ registry: fake.registry });

  assert.deepEqual(fake.calls, [`remove:${DIRECTORY_KEY}`, `remove:${DRIVE_KEY}`]);
});

test("对账（开启）：重写两个键，使路径与文案保持最新", async () => {
  const fake = createFakeRegistry({
    [DIRECTORY_KEY]: '"D:\\old\\TCode.exe" --open-workspace "%1"',
  });
  const logger = createFakeLogger();

  await reconcileWindowsOpenFolderContextMenu({
    ...baseOptions,
    platform: "win32",
    enabled: true,
    logger,
    env: {},
    registry: fake.registry,
  });

  assert.deepEqual(fake.calls, ["add:8"]);
  assert.equal(fake.commands.get(DIRECTORY_KEY), OWN_COMMAND);
  assert.equal(fake.commands.get(DRIVE_KEY), OWN_COMMAND);
});

test("对账（关闭）：只删除命令指向当前可执行文件的键，比较不区分大小写", async () => {
  const fake = createFakeRegistry({
    [DIRECTORY_KEY]: OWN_COMMAND.toUpperCase(),
    [DRIVE_KEY]: OWN_COMMAND,
  });
  const logger = createFakeLogger();

  await reconcileWindowsOpenFolderContextMenu({
    ...baseOptions,
    platform: "win32",
    enabled: false,
    logger,
    env: {},
    registry: fake.registry,
  });

  assert.equal(fake.commands.size, 0);
  assert.deepEqual(
    fake.calls.filter((call) => call.startsWith("remove:")),
    [`remove:${DIRECTORY_KEY}`, `remove:${DRIVE_KEY}`],
  );
  assert.equal(
    logger.entries.some((entry) => entry.level === "warn"),
    false,
  );
});

test("对账（关闭）：命令指向其他安装的键保持不动，不存在的键跳过", async () => {
  const other = '"D:\\Other\\TCode Preview.exe" --open-workspace "%1"';
  const fake = createFakeRegistry({ [DIRECTORY_KEY]: other });
  const logger = createFakeLogger();

  await reconcileWindowsOpenFolderContextMenu({
    ...baseOptions,
    platform: "win32",
    enabled: false,
    logger,
    env: {},
    registry: fake.registry,
  });

  assert.equal(fake.commands.get(DIRECTORY_KEY), other);
  assert.equal(
    fake.calls.some((call) => call.startsWith("remove:")),
    false,
  );
  const kept = logger.entries.find((entry) => entry.message.includes("指向其他安装"));
  assert.ok(kept, "必须记录保留原因，便于排查菜单为何仍在");
  assert.deepEqual(kept.detail, { key: DIRECTORY_KEY, command: other });
});

test("对账（关闭）：读取一个键失败只记 warn，不影响另一个键，也不向外抛出", async () => {
  const fake = createFakeRegistry({ [DIRECTORY_KEY]: OWN_COMMAND, [DRIVE_KEY]: OWN_COMMAND });
  fake.failures.set(`read:${DIRECTORY_KEY}`, new Error("reg.exe 无法启动"));
  const logger = createFakeLogger();

  await reconcileWindowsOpenFolderContextMenu({
    ...baseOptions,
    platform: "win32",
    enabled: false,
    logger,
    env: {},
    registry: fake.registry,
  });

  assert.equal(fake.commands.has(DIRECTORY_KEY), true);
  assert.equal(fake.commands.has(DRIVE_KEY), false);
  const warning = logger.entries.find((entry) => entry.level === "warn");
  assert.ok(warning);
  assert.deepEqual(warning.detail, { key: DIRECTORY_KEY, error: "reg.exe 无法启动" });
});

test("对账（开启）：写入失败只记 warn 并保留底层错误信息，不向外抛出", async () => {
  const fake = createFakeRegistry();
  fake.failures.set("add", new Error("reg.exe add 失败，退出码 1：拒绝访问"));
  const logger = createFakeLogger();

  await reconcileWindowsOpenFolderContextMenu({
    ...baseOptions,
    platform: "win32",
    enabled: true,
    logger,
    env: {},
    registry: fake.registry,
  });

  const warning = logger.entries.find((entry) => entry.level === "warn");
  assert.ok(warning);
  assert.deepEqual(warning.detail, { error: "reg.exe add 失败，退出码 1：拒绝访问" });
});

test("对账：TCODE_SKIP_SYSTEM_INTEGRATION=1 时不读也不写注册表", async () => {
  for (const enabled of [true, false]) {
    const fake = createFakeRegistry({ [DIRECTORY_KEY]: OWN_COMMAND });

    await reconcileWindowsOpenFolderContextMenu({
      ...baseOptions,
      platform: "win32",
      enabled,
      logger: createFakeLogger(),
      env: { TCODE_SKIP_SYSTEM_INTEGRATION: "1" },
      registry: fake.registry,
    });

    assert.deepEqual(fake.calls, [], `enabled=${enabled} 时不得访问注册表`);
  }
});

test("对账：非 Windows 平台不访问注册表", async () => {
  const fake = createFakeRegistry();

  for (const platform of ["darwin", "linux"] as const) {
    await reconcileWindowsOpenFolderContextMenu({
      ...baseOptions,
      platform,
      enabled: true,
      logger: createFakeLogger(),
      env: {},
      registry: fake.registry,
    });
  }

  assert.deepEqual(fake.calls, []);
});

test("菜单键只有 Directory 与 Drive 两个", () => {
  assert.deepEqual([...WINDOWS_OPEN_FOLDER_MENU_KEYS], [DIRECTORY_KEY, DRIVE_KEY]);
});

test("解析 reg export：读取 UTF-16 导出文件中的默认值，还原转义的反斜杠与引号", () => {
  const text = [
    "Windows Registry Editor Version 5.00",
    "",
    "[HKEY_CURRENT_USER\\Software\\Classes\\Directory\\shell\\TCode.OpenInTCode\\command]",
    '@="\\"C:\\\\Users\\\\张三\\\\AppData\\\\Local\\\\Programs\\\\TCode\\\\TCode.exe\\" --open-workspace \\"%1\\""',
    "",
  ].join("\r\n");

  assert.equal(
    parseRegExportDefaultValue(text),
    '"C:\\Users\\张三\\AppData\\Local\\Programs\\TCode\\TCode.exe" --open-workspace "%1"',
  );
});

test("解析 reg export：非字符串默认值或没有默认值时返回 null", () => {
  assert.equal(
    parseRegExportDefaultValue("[HKEY_CURRENT_USER\\x\\command]\r\n@=hex(2):22,00\r\n"),
    null,
  );
  assert.equal(parseRegExportDefaultValue("[HKEY_CURRENT_USER\\x\\command]\r\n"), null);
});

test("解码 reg.exe 输出：按控制台 OEM 代码页还原中文系统的本地化错误文本", () => {
  // “错误: 拒绝访问。”按 GBK（代码页 936）编码的字节，与真实中文系统上 reg.exe 的 stderr 一致。
  const gbkBytes = Buffer.from([
    0xb4, 0xed, 0xce, 0xf3, 0x3a, 0x20, 0xbe, 0xdc, 0xbe, 0xf8, 0xb7, 0xc3, 0xce, 0xca, 0xa1, 0xa3,
  ]);
  assert.equal(decodeRegExeOutput(gbkBytes, "936"), "错误: 拒绝访问。");

  // 控制台为 UTF-8（代码页 65001）时按 UTF-8 还原，并去掉结尾换行。
  assert.equal(
    decodeRegExeOutput(Buffer.from("错误: 拒绝访问。\r\n", "utf8"), "65001"),
    "错误: 拒绝访问。",
  );
});

test("解码 reg.exe 输出：探测不到或不认识的代码页退回 UTF-8，英文文本不受影响", () => {
  const english = Buffer.from("ERROR: Access is denied.\r\n", "utf8");
  assert.equal(decodeRegExeOutput(english, null), "ERROR: Access is denied.");
  assert.equal(decodeRegExeOutput(english, "437"), "ERROR: Access is denied.");
});

test("解析 OEM 代码页：从 reg query 的输出取出 OEMCP，取不到时返回 null", () => {
  const text = [
    "",
    "HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage",
    "    OEMCP    REG_SZ    936",
    "",
  ].join("\r\n");
  assert.equal(parseOemCodePage(text), "936");
  assert.equal(
    parseOemCodePage("ERROR: The system was unable to find the specified registry key."),
    null,
  );
});

test(
  "真实 reg.exe：查询不存在的键失败时，错误文本没有乱码",
  { skip: process.platform !== "win32" },
  async () => {
    // 只读查询一个不存在的键，不会改动注册表。
    const result = await runRegExe(["query", "HKCU\\Software\\TCodeQaMissingKey-不存在"]);

    assert.equal(result.exitCode, 1);
    assert.ok(result.stderr.length > 0, "reg.exe 应在 stderr 给出错误文本");
    assert.equal(result.stderr.includes("\uFFFD"), false, `stderr 出现乱码：${result.stderr}`);
  },
);

type RegCall = { args: readonly string[] };

/** 按脚本回应 reg.exe：每次调用取出下一个结果，并可在 export 时写入文件。 */
function createScriptedRunner(
  script: { exitCode: number; stderr?: string; exportText?: string }[],
) {
  const calls: RegCall[] = [];
  return {
    calls,
    runReg: async (args: readonly string[]) => {
      calls.push({ args });
      const step = script[calls.length - 1];
      assert.ok(step, `未预期的 reg.exe 调用：${args.join(" ")}`);
      if (args[0] === "export" && step.exportText !== undefined) {
        // export 的第三个参数是导出文件，内容按 reg.exe 的 UTF-16LE（含 BOM）写入。
        await writeFile(args[2] as string, Buffer.from(`\uFEFF${step.exportText}`, "utf16le"));
      }
      return { exitCode: step.exitCode, stderr: step.stderr ?? "" };
    },
  };
}

test("reg.exe 注册表：删除后再查询确认键已不存在；删除退出码非 0 但键已不存在也算成功", async () => {
  const deleted = createScriptedRunner([{ exitCode: 0 }, { exitCode: 1 }]);
  await createRegExeRegistry({ runReg: deleted.runReg }).remove(DIRECTORY_KEY);
  assert.deepEqual(
    deleted.calls.map((call) => call.args),
    [
      ["delete", DIRECTORY_KEY, "/f"],
      ["query", DIRECTORY_KEY],
    ],
  );

  const alreadyMissing = createScriptedRunner([{ exitCode: 1 }, { exitCode: 1 }]);
  await createRegExeRegistry({ runReg: alreadyMissing.runReg }).remove(DRIVE_KEY);
});

test("reg.exe 注册表：删除后键仍存在则失败，错误带上键、退出码与 stderr", async () => {
  const runner = createScriptedRunner([{ exitCode: 1, stderr: "拒绝访问" }, { exitCode: 0 }]);

  await assert.rejects(
    () => createRegExeRegistry({ runReg: runner.runReg }).remove(DIRECTORY_KEY),
    {
      message: `注册表项仍存在：${DIRECTORY_KEY}（reg delete 退出码 1：拒绝访问）`,
    },
  );
});

test("reg.exe 注册表：写入退出码非 0 时抛错并带上子命令与 stderr", async () => {
  const runner = createScriptedRunner([{ exitCode: 0 }, { exitCode: 5, stderr: "拒绝访问" }]);
  const operations = buildWindowsOpenFolderRegistryOperations({
    executablePath: EXECUTABLE,
    appArgs: [],
    locale: "zh-CN",
  }).slice(0, 2);

  await assert.rejects(() => createRegExeRegistry({ runReg: runner.runReg }).add(operations), {
    message: "reg.exe add 失败，退出码 5：拒绝访问",
  });
});

test("reg.exe 注册表：通过 export 读取 command 默认值，并清理临时导出文件", async () => {
  const exportText = [
    "Windows Registry Editor Version 5.00",
    "",
    `[HKEY_CURRENT_USER\\Software\\Classes\\Directory\\shell\\TCode.OpenInTCode\\command]`,
    '@="\\"C:\\\\Program Files\\\\TCode\\\\TCode.exe\\" --open-workspace \\"%1\\""',
    "",
  ].join("\r\n");
  const runner = createScriptedRunner([{ exitCode: 0, exportText }]);
  const workDirectory = await mkdtemp(join(tmpdir(), "tcode-reg-export-test-"));

  try {
    const command = await createRegExeRegistry({
      runReg: runner.runReg,
      createTempDirectory: () => mkdtemp(join(workDirectory, "export-")),
    }).readCommand(DIRECTORY_KEY);

    assert.equal(command, OWN_COMMAND);
    assert.equal(runner.calls[0]?.args[0], "export");
    assert.equal(runner.calls[0]?.args[1], `${DIRECTORY_KEY}\\command`);
    assert.equal(dirname(runner.calls[0]?.args[2] as string).startsWith(workDirectory), true);
    assert.deepEqual(await readdir(workDirectory), [], "导出文件与临时目录必须被清理");
  } finally {
    await rm(workDirectory, { recursive: true, force: true });
  }
});

test("reg.exe 注册表：export 退出码非 0（键不存在）时返回 null，同样清理临时目录", async () => {
  const runner = createScriptedRunner([{ exitCode: 1 }]);
  const workDirectory = await mkdtemp(join(tmpdir(), "tcode-reg-export-test-"));

  try {
    const command = await createRegExeRegistry({
      runReg: runner.runReg,
      createTempDirectory: () => mkdtemp(join(workDirectory, "export-")),
    }).readCommand(DRIVE_KEY);

    assert.equal(command, null);
    assert.deepEqual(await readdir(workDirectory), []);
  } finally {
    await rm(workDirectory, { recursive: true, force: true });
  }
});

/** 设置页开关控制器的测试夹具：注册表、设置写入与广播都用内存实现，并按发生顺序记录事件。 */
function createControllerHarness(
  options: {
    platform?: NodeJS.Platform;
    registry?: WindowsOpenFolderRegistry;
    persistFailure?: Error;
    notifyFailure?: Error;
  } = {},
) {
  const fake = createFakeRegistry();
  const logger = createFakeLogger();
  const events: string[] = [];
  const state = { locale: "zh-CN" as Locale };
  // 默认把内存注册表包一层，让注册表调用与持久化、通知按真实发生顺序进入同一个事件列表。
  const recordingRegistry: WindowsOpenFolderRegistry = {
    async add(operations) {
      events.push("registry:add");
      await fake.registry.add(operations);
    },
    async remove(key) {
      events.push(`registry:remove:${key}`);
      await fake.registry.remove(key);
    },
    readCommand: (key) => fake.registry.readCommand(key),
  };
  const controller = createWindowsOpenFolderMenuController({
    platform: options.platform ?? "win32",
    getMenuOptions: () => ({ ...baseOptions, locale: state.locale }),
    persistEnabled: async (enabled) => {
      events.push(`persist:${enabled}`);
      if (options.persistFailure) {
        throw options.persistFailure;
      }
    },
    notifySettingsChanged: () => {
      events.push("notify");
      if (options.notifyFailure) {
        throw options.notifyFailure;
      }
    },
    logger,
    registry: options.registry ?? recordingRegistry,
  });

  return { controller, fake, logger, events, state };
}

test("设置开关：开启时先写注册表，再持久化，最后通知窗口", async () => {
  const harness = createControllerHarness();

  const result = await harness.controller.setEnabled(true);

  assert.deepEqual(result, { success: true });
  assert.equal(harness.controller.isEnabled(), true);
  assert.deepEqual(harness.events, ["registry:add", "persist:true", "notify"]);
  assert.equal(harness.fake.commands.get(DIRECTORY_KEY), OWN_COMMAND);
  assert.equal(harness.fake.commands.get(DRIVE_KEY), OWN_COMMAND);
});

test("设置开关：关闭时无条件删除两个键，再持久化并通知", async () => {
  const harness = createControllerHarness();
  harness.fake.commands.set(DIRECTORY_KEY, '"D:\\其他安装\\TCode.exe" --open-workspace "%1"');
  harness.fake.commands.set(DRIVE_KEY, OWN_COMMAND);
  harness.controller.syncEnabled(true);

  const result = await harness.controller.setEnabled(false);

  assert.deepEqual(result, { success: true });
  assert.equal(harness.controller.isEnabled(), false);
  assert.deepEqual(harness.events, [
    `registry:remove:${DIRECTORY_KEY}`,
    `registry:remove:${DRIVE_KEY}`,
    "persist:false",
    "notify",
  ]);
  assert.equal(harness.fake.commands.size, 0, "用户主动关闭时不论命令指向哪个安装都要删除");
});

test("设置开关：注册表失败时返回底层原因，不写设置也不通知，状态保持原值", async () => {
  const harness = createControllerHarness();
  harness.fake.failures.set("add", new Error("reg.exe add 失败，退出码 5：拒绝访问"));

  const result = await harness.controller.setEnabled(true);

  assert.deepEqual(result, { success: false, error: "reg.exe add 失败，退出码 5：拒绝访问" });
  assert.equal(harness.controller.isEnabled(), false);
  assert.deepEqual(harness.events, ["registry:add"]);
  assert.equal(harness.logger.entries.at(-1)?.level, "warn");
  assert.deepEqual(harness.logger.entries.at(-1)?.detail, {
    enabled: true,
    error: "reg.exe add 失败，退出码 5：拒绝访问",
  });
});

test("设置开关：关闭时有一个键删不掉，返回失败并保持开启状态", async () => {
  const harness = createControllerHarness();
  harness.fake.commands.set(DIRECTORY_KEY, OWN_COMMAND);
  harness.fake.commands.set(DRIVE_KEY, OWN_COMMAND);
  harness.fake.failures.set(`remove:${DRIVE_KEY}`, new Error(`注册表项仍存在：${DRIVE_KEY}`));
  harness.controller.syncEnabled(true);

  const result = await harness.controller.setEnabled(false);

  assert.deepEqual(result, { success: false, error: `注册表项仍存在：${DRIVE_KEY}` });
  assert.equal(harness.controller.isEnabled(), true);
  assert.deepEqual(harness.events, [
    `registry:remove:${DIRECTORY_KEY}`,
    `registry:remove:${DRIVE_KEY}`,
  ]);
  assert.equal(harness.fake.commands.has(DIRECTORY_KEY), false, "能删除的键不应因另一个失败而保留");
});

test("设置开关：持久化失败时返回失败，不通知窗口，状态保持原值", async () => {
  const harness = createControllerHarness({ persistFailure: new Error("磁盘已满") });

  const result = await harness.controller.setEnabled(true);

  assert.deepEqual(result, { success: false, error: "磁盘已满" });
  assert.equal(harness.controller.isEnabled(), false);
  assert.deepEqual(harness.events, ["registry:add", "persist:true"]);
});

test("设置开关：通知窗口失败只记 warn，切换结果仍为成功", async () => {
  const harness = createControllerHarness({ notifyFailure: new Error("窗口已销毁") });

  const result = await harness.controller.setEnabled(true);

  assert.deepEqual(result, { success: true });
  assert.equal(harness.controller.isEnabled(), true);
  const warning = harness.logger.entries.find((entry) => entry.level === "warn");
  assert.equal(warning?.message, "[open-folder] 右键菜单设置已保存，但通知窗口刷新失败");
  assert.deepEqual(warning?.detail, { enabled: true, error: "窗口已销毁" });
});

test("设置开关：非 Windows 平台直接拒绝，不访问注册表也不写设置", async () => {
  const harness = createControllerHarness({ platform: "darwin" });

  const result = await harness.controller.setEnabled(true);

  assert.deepEqual(result, {
    success: false,
    error: "仅 Windows 支持资源管理器右键菜单，当前平台：darwin",
  });
  assert.deepEqual(harness.fake.calls, []);
  assert.deepEqual(harness.events, []);
  assert.equal(harness.controller.isEnabled(), false);
});

test("设置开关：显式切换不受 TCODE_SKIP_SYSTEM_INTEGRATION 影响", async () => {
  const previous = process.env.TCODE_SKIP_SYSTEM_INTEGRATION;
  process.env.TCODE_SKIP_SYSTEM_INTEGRATION = "1";

  try {
    const harness = createControllerHarness();

    const result = await harness.controller.setEnabled(true);

    assert.deepEqual(result, { success: true });
    assert.equal(harness.fake.calls.length, 1);
  } finally {
    if (previous === undefined) {
      delete process.env.TCODE_SKIP_SYSTEM_INTEGRATION;
    } else {
      process.env.TCODE_SKIP_SYSTEM_INTEGRATION = previous;
    }
  }
});

test("设置开关：每次开启都按当前语言写入菜单文案", async () => {
  const fake = createFakeRegistry();
  const labels: string[] = [];
  const registry: WindowsOpenFolderRegistry = {
    ...fake.registry,
    async add(operations) {
      labels.push(operations[0]?.args[4] ?? "");
    },
  };
  const harness = createControllerHarness({ registry });

  await harness.controller.setEnabled(true);
  harness.state.locale = "en-US";
  await harness.controller.setEnabled(true);

  assert.deepEqual(labels, ["在TCode中打开", "Open in TCode"]);
});

test("设置开关：连续切换按调用顺序串行执行，后一次在前一次完成后才开始", async () => {
  const fake = createFakeRegistry();
  const order: string[] = [];
  let releaseFirst: () => void = () => {};
  const firstGate = new Promise<void>((resolveGate) => {
    releaseFirst = resolveGate;
  });
  const registry: WindowsOpenFolderRegistry = {
    ...fake.registry,
    async add(operations) {
      order.push("add:start");
      await firstGate;
      await fake.registry.add(operations);
      order.push("add:end");
    },
    async remove(key) {
      order.push(`remove:${key}`);
      await fake.registry.remove(key);
    },
  };
  const harness = createControllerHarness({ registry });

  const opening = harness.controller.setEnabled(true);
  const closing = harness.controller.setEnabled(false);
  await new Promise((resolveTick) => setImmediate(resolveTick));
  assert.deepEqual(order, ["add:start"], "关闭必须等开启完成后才能开始");

  releaseFirst();
  const results = await Promise.all([opening, closing]);

  assert.deepEqual(results, [{ success: true }, { success: true }]);
  assert.deepEqual(order, [
    "add:start",
    "add:end",
    `remove:${DIRECTORY_KEY}`,
    `remove:${DRIVE_KEY}`,
  ]);
  assert.equal(harness.controller.isEnabled(), false);
});

test("设置开关：前一次失败不会阻塞后一次执行", async () => {
  const harness = createControllerHarness();
  harness.fake.failures.set("add", new Error("拒绝访问"));

  const failed = await harness.controller.setEnabled(true);
  harness.fake.failures.delete("add");
  const succeeded = await harness.controller.setEnabled(true);

  assert.equal(failed.success, false);
  assert.deepEqual(succeeded, { success: true });
  assert.equal(harness.controller.isEnabled(), true);
});

test("设置开关：启动同步只更新内存状态，不访问注册表", () => {
  const harness = createControllerHarness();

  harness.controller.syncEnabled(true);

  assert.equal(harness.controller.isEnabled(), true);
  assert.deepEqual(harness.fake.calls, []);
});
