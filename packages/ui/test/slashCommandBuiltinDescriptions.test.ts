import assert from "node:assert/strict";
import test from "node:test";
import type { TCodeSlashCommand } from "@tcode/shared";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { buildSlashSuggestions } from "../src/slashCommandHelpers.js";

/** 与 CLI 协议目录 `listProtocolSlashCommands` 当前返回的内置命令英文说明保持一致。 */
const PROTOCOL_COMMANDS: TCodeSlashCommand[] = [
  {
    name: "goal",
    description: "Show or set the current session goal.",
    inputHint: "/goal [pause|resume|clear|replace <objective>|<objective>]",
    source: "builtin",
  },
  {
    name: "workflow",
    description: "Design and launch a dynamic workflow for a task.",
    inputHint: "/workflow [what the workflow should accomplish]",
    source: "builtin",
  },
  {
    name: "compact",
    description: "Compact the current conversation with optional instructions.",
    inputHint: "/compact [instructions]",
    source: "builtin",
  },
  {
    name: "init",
    description: "Create or update workspace AGENTS.md instructions.",
    inputHint: "/init [notes]",
    source: "builtin",
  },
  {
    name: "plan",
    description: "Switch to Plan mode and optionally send a task.",
    inputHint: "/plan [task]",
    source: "builtin",
  },
];

/** 缺少键时直接抛错，保证每个内置命令的说明键都真实存在于对应语言包。 */
function createFormatter(messages: Record<string, string>) {
  return (messageId: string): string => {
    const message = messages[messageId];
    assert.ok(message, `语言包缺少 ${messageId}`);
    return message;
  };
}

test("中文界面下五条内置命令的说明都是中文，不再显示协议里的英文原文", () => {
  const suggestions = buildSlashSuggestions(PROTOCOL_COMMANDS, createFormatter(zhCN));

  assert.equal(suggestions.length, PROTOCOL_COMMANDS.length);
  for (const suggestion of suggestions) {
    assert.match(
      suggestion.description ?? "",
      /[\u4e00-\u9fff]/,
      `${suggestion.value} 的说明应含中文`,
    );
  }
  assert.equal(
    suggestions.find((item) => item.value === "compact")?.description,
    "压缩当前对话，可附带摘要要求",
  );
});

test("英文界面下说明与协议原文一致", () => {
  const suggestions = buildSlashSuggestions(PROTOCOL_COMMANDS, createFormatter(enUS));

  for (const suggestion of suggestions) {
    const source = PROTOCOL_COMMANDS.find((command) => command.name === suggestion.value);
    assert.equal(suggestion.description, source?.description);
  }
});

test("中文说明不影响英文关键词搜索：协议原文仍在 keywords 里", () => {
  const [goal] = buildSlashSuggestions([PROTOCOL_COMMANDS[0]!], createFormatter(zhCN));

  assert.ok(goal?.keywords?.includes("Show or set the current session goal."));
  assert.ok(goal?.keywords?.includes("goal"));
});

test("自定义命令的说明来自用户文件，保持原文，即使与内置命令同名", () => {
  const custom: TCodeSlashCommand = {
    name: "compact",
    description: "用户自己写的说明",
    source: "custom",
  };

  const [suggestion] = buildSlashSuggestions([custom], createFormatter(zhCN));

  assert.equal(suggestion?.description, "用户自己写的说明");
});

test("名单之外的内置命令和未提供本地化函数的调用保持协议原文", () => {
  const unknownBuiltin: TCodeSlashCommand = {
    name: "future-command",
    description: "A future builtin command.",
    source: "builtin",
  };

  const [localized] = buildSlashSuggestions([unknownBuiltin], createFormatter(zhCN));
  const [plain] = buildSlashSuggestions([PROTOCOL_COMMANDS[2]!]);

  assert.equal(localized?.description, "A future builtin command.");
  assert.equal(plain?.description, "Compact the current conversation with optional instructions.");
});
