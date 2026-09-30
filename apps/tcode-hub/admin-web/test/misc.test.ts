import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compactJson,
  countScenes,
  isValidConfigKey,
  parseJson,
  prettyJson,
} from "../src/lib/jsonText.js";
import { isPlaintextRemoteOrigin } from "../src/lib/origin.js";
import { pathToRoute, routeToPath, ROUTE_IDS } from "../src/routes.js";
import { resolveAppliedTheme, resolveThemeMode } from "../src/theme.js";

describe("页面路由", () => {
  it("路径与路由互相还原", () => {
    for (const id of ROUTE_IDS) assert.equal(pathToRoute(routeToPath(id)), id);
  });

  it("概览对应 /admin，其余页面在其下一级", () => {
    assert.equal(routeToPath("overview"), "/admin");
    assert.equal(routeToPath("plugins"), "/admin/plugins");
  });

  it("容忍末尾斜杠，无法识别的路径回到概览", () => {
    assert.equal(pathToRoute("/admin/"), "overview");
    assert.equal(pathToRoute("/admin/plugins/"), "plugins");
    assert.equal(pathToRoute("/admin/unknown"), "overview");
    assert.equal(pathToRoute("/admin/plugins/extra"), "overview");
  });
});

describe("主题选择", () => {
  it("只接受明确保存的明暗选择，其余跟随系统", () => {
    assert.equal(resolveThemeMode("light"), "light");
    assert.equal(resolveThemeMode("dark"), "dark");
    assert.equal(resolveThemeMode(null), "system");
    assert.equal(resolveThemeMode("sepia"), "system");
  });

  it("跟随系统时取决于系统偏好，显式选择不受系统影响", () => {
    assert.equal(resolveAppliedTheme("system", true), "dark");
    assert.equal(resolveAppliedTheme("system", false), "light");
    assert.equal(resolveAppliedTheme("light", true), "light");
    assert.equal(resolveAppliedTheme("dark", false), "dark");
  });
});

describe("明文传输提示", () => {
  it("http 访问非回环地址时提示，https 与回环地址不提示", () => {
    assert.equal(isPlaintextRemoteOrigin({ protocol: "http:", hostname: "192.168.9.164" }), true);
    assert.equal(isPlaintextRemoteOrigin({ protocol: "https:", hostname: "hub.internal" }), false);
    assert.equal(isPlaintextRemoteOrigin({ protocol: "http:", hostname: "localhost" }), false);
    assert.equal(isPlaintextRemoteOrigin({ protocol: "http:", hostname: "127.0.0.1" }), false);
    assert.equal(isPlaintextRemoteOrigin({ protocol: "http:", hostname: "[::1]" }), false);
  });
});

describe("JSON 文本辅助", () => {
  it("配置键格式与 Hub 一致", () => {
    assert.equal(isValidConfigKey("desktopContextPrompt"), true);
    assert.equal(isValidConfigKey("a.b-c_d1"), true);
    assert.equal(isValidConfigKey("1abc"), false);
    assert.equal(isValidConfigKey(""), false);
    assert.equal(isValidConfigKey("a b"), false);
    assert.equal(isValidConfigKey(`a${"x".repeat(128)}`), false);
    assert.equal(isValidConfigKey(`a${"x".repeat(127)}`), true);
  });

  it("parseJson 区分合法与非法文本，合法的 null 也算成功", () => {
    assert.deepEqual(parseJson('{"a":1}'), { ok: true, value: { a: 1 } });
    assert.deepEqual(parseJson("null"), { ok: true, value: null });
    assert.deepEqual(parseJson("{oops"), { ok: false });
  });

  it("countScenes 接受数组与 data 包装，其余形状返回 null", () => {
    assert.equal(countScenes([{}, {}]), 2);
    assert.equal(countScenes({ data: [{}] }), 1);
    assert.equal(countScenes({ data: "x" }), null);
    assert.equal(countScenes("x"), null);
    assert.equal(countScenes(null), null);
  });

  it("预览函数处理 undefined 与结构化值", () => {
    assert.equal(compactJson(undefined), "");
    assert.equal(compactJson({ a: [1, 2] }), '{"a":[1,2]}');
    assert.equal(prettyJson({ a: 1 }), '{\n  "a": 1\n}');
    assert.equal(prettyJson(undefined), "");
  });
});
