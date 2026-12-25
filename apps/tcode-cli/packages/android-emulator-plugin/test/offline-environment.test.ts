import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const guidanceFiles = [
  "skills/android-dev/SKILL.md",
  "skills/android-dev/INSTALL_ENVIRONMENT.md",
  "commands/android-dev.md",
  "README.md",
] as const;

const forbiddenOnlineCommands = [
  /\bbrew\s+install\b/i,
  /\bwinget\s+install\b/i,
  /\bsdkmanager(?:\.bat)?\b[^\r\n]*--(?:install|licenses)\b/i,
  /\bavdmanager(?:\.bat)?\b[^\r\n]*\bdelete\b/i,
  /(?:^|[\s`])gradle(?:\.bat)?\s+wrapper\b/m,
  /\b(?:curl|wget)\s+(?:-|https?:\/\/)/i,
  /\bInvoke-WebRequest\b/i,
] as const;

async function readPackageFile(relativePath: string): Promise<string> {
  return readFile(path.join(packageRoot, ...relativePath.split("/")), "utf8");
}

test("随包 Android 指引只报告离线缺项，不指导在线安装", async () => {
  const guidance = new Map<string, string>();
  for (const relativePath of guidanceFiles) {
    const text = await readPackageFile(relativePath);
    guidance.set(relativePath, text);
    for (const pattern of forbiddenOnlineCommands) {
      expect(text, `${relativePath} 不得包含在线安装命令 ${pattern}`).not.toMatch(pattern);
    }
  }

  const skill = guidance.get("skills/android-dev/SKILL.md") ?? "";
  expect(skill).toContain("## 离线环境规则（必须遵守）");
  expect(skill).toContain("管理员");
  expect(skill).toContain("--offline");
  expect(skill).toContain("GRADLE_USER_HOME");
  expect(skill).toContain("Homebrew");
  expect(skill).toContain("winget");
  expect(skill).toContain("不得执行工作区内的同名 `adb`");
  expect(skill).toContain("不得覆盖或删除已有 AVD");
  expect(skill).toContain("`INSTALL_ENVIRONMENT.md`");

  const install = guidance.get("skills/android-dev/INSTALL_ENVIRONMENT.md") ?? "";
  expect(install).toContain("## 离线环境规则（必须遵守）");
  expect(install).toContain("android_preflight");
  expect(install).toContain("管理员从离线介质准备");
  expect(install).toContain("GRADLE_USER_HOME");
  expect(install).toContain("--offline");
  expect(install).toContain("不得覆盖或删除已有 AVD");

  const command = guidance.get("commands/android-dev.md") ?? "";
  expect(command).toContain("android_preflight");
  expect(command).toContain("skills/android-dev/INSTALL_ENVIRONMENT.md");
  expect(command).toContain("离线");
  expect(command).toContain("管理员");

  const readme = guidance.get("README.md") ?? "";
  expect(readme).toContain("--offline");
  expect(readme).toContain("GRADLE_USER_HOME");
  expect(readme).toMatch(/administrator[^\n]*offline|offline[^\n]*administrator/i);
});

test("插件配置与 MCP 工具提示不指导在线准备依赖", async () => {
  const manifest = JSON.parse(await readPackageFile(".tcode-plugin/plugin.json")) as {
    userConfig?: Record<string, { description?: string }>;
  };
  const descriptions = Object.values(manifest.userConfig ?? {}).map(
    (item) => item.description ?? "",
  );
  expect(descriptions.length).toBeGreaterThan(0);
  for (const description of descriptions) {
    expect(description).not.toMatch(/\binstall(?:ation|ing|s|ed)?\b/i);
  }

  const serverSource = await readPackageFile("src/mcp/server.ts");
  expect(serverSource).not.toContain(
    "Confirm SDK package and license configuration with the user first.",
  );
  expect(serverSource).toContain("Missing dependencies are reported for offline preparation");
  expect(serverSource).toContain(
    "Create an Android Virtual Device from an already installed SDK system image.",
  );
  expect(serverSource).toContain("Never download packages, accept SDK licenses, or delete");

  const preflightSource = await readPackageFile("src/providers/preflight.ts");
  expect(preflightSource).not.toMatch(/\bInstall\b/);
  expect(preflightSource).toContain("offline preparation");
  expect(preflightSource).toContain("administrator");

  const projectSource = await readPackageFile("src/providers/project.ts");
  expect(projectSource).not.toContain("Install Gradle or generate ./gradlew before building.");
  expect(projectSource).toContain("administrator offline preparation");
  expect(projectSource).toContain("--offline");
});
