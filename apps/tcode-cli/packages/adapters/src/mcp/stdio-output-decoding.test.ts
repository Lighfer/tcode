import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { attachMcpStdioLogging, decodeStdioOutput } from "./stdio-diagnostics.js";

/** “不是内部或外部命令”在 GBK（代码页 936）下的字节，来自中文 Windows 命令解释器的真实输出形态。 */
const GBK_NOT_RECOGNIZED = Buffer.from([
  0xb2, 0xbb, 0xca, 0xc7, 0xc4, 0xda, 0xb2, 0xbf, 0xbb, 0xf2, 0xcd, 0xe2, 0xb2, 0xbf, 0xc3, 0xfc,
  0xc1, 0xee,
]);

test("合法的 UTF-8 输出原样解码，不受平台影响", () => {
  const utf8 = Buffer.from("启动失败：缺少依赖 ok", "utf8");

  assert.equal(
    decodeStdioOutput(utf8, { platform: "win32", locale: "zh-CN" }),
    "启动失败：缺少依赖 ok",
  );
  assert.equal(
    decodeStdioOutput(utf8, { platform: "linux", locale: "zh-CN" }),
    "启动失败：缺少依赖 ok",
  );
});

test("中文 Windows 命令解释器按 GBK 输出的错误说明不再变成替换字符", () => {
  const text = decodeStdioOutput(GBK_NOT_RECOGNIZED, { platform: "win32", locale: "zh-CN" });

  assert.equal(text, "不是内部或外部命令");
  assert.equal(text.includes("\uFFFD"), false);
});

test("繁体中文系统使用 Big5 解码", () => {
  // “中文”在 Big5（代码页 950）下的字节。
  const big5 = Buffer.from([0xa4, 0xa4, 0xa4, 0xe5]);

  assert.equal(decodeStdioOutput(big5, { platform: "win32", locale: "zh-TW" }), "中文");
});

test("非 Windows 平台遇到非法 UTF-8 保持有损解码，不猜测编码", () => {
  const text = decodeStdioOutput(GBK_NOT_RECOGNIZED, { platform: "linux", locale: "zh-CN" });

  assert.equal(text.includes("\uFFFD"), true);
});

test("无法识别的系统语言回退到单字节编码，ASCII 部分保持可读", () => {
  const mixed = Buffer.concat([Buffer.from("'qa-no-such-binary' "), Buffer.from([0xe9, 0x20])]);
  const text = decodeStdioOutput(mixed, { platform: "win32", locale: "de-DE" });

  assert.equal(text.startsWith("'qa-no-such-binary' "), true);
  assert.equal(text.includes("\uFFFD"), false);
});

function createFakeTransport() {
  const stderr = new EventEmitter();
  return { stderr, emit: (chunk: Buffer) => stderr.emit("data", chunk) };
}

test("UTF-8 字符被分块边界切开时，合并后仍能完整解码", () => {
  const bytes = Buffer.from("启动失败", "utf8");
  const transport = createFakeTransport();
  const readTail = attachMcpStdioLogging("demo", transport, undefined, 4000);

  // 第二个字的三个字节被切成两块。
  transport.emit(bytes.subarray(0, 4));
  transport.emit(bytes.subarray(4));

  assert.equal(readTail(), "启动失败");
});

test("超过尾部上限时在字符与行边界截断，不留下残缺字符也不泄露截断行内的凭据", () => {
  const transport = createFakeTransport();
  // "启动a\n失败启动" 共 20 字节；上限 4 个字符 = 16 字节，截断点落在“动”的中间字节。
  // createBoundedByteBuffer 先跳过多字节续字节保证整段是合法 UTF-8，再丢弃首行残片并保留后 4 个字符。
  const readTail = attachMcpStdioLogging("demo", transport, undefined, 4);

  transport.emit(Buffer.from("启动a\n失败启动", "utf8"));

  assert.equal(readTail(), "失败启动");
});

test("截断尾部若已无任何换行符（单个超长行），为防泄露被截断键名的凭据而失败关闭", () => {
  const transport = createFakeTransport();
  const readTail = attachMcpStdioLogging("demo", transport, undefined, 4);

  transport.emit(Buffer.from("启动失败启动", "utf8"));

  assert.equal(readTail(), undefined);
});

test("没有输出时不返回诊断文本", () => {
  const transport = createFakeTransport();
  const readTail = attachMcpStdioLogging("demo", transport, undefined, 4000);

  assert.equal(readTail(), undefined);
});
