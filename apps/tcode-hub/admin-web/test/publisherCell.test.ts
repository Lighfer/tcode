import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { refreshIpUsers } from "../src/hooks/useIpUsers.js";

// tsx 只对 tsconfig「include」范围内的文件应用编译选项，admin-web 源码不在 Hub 包的范围内，
// 组件里的 JSX 因此按经典方式转换为 React.createElement；先提供全局 React，再加载组件。
(globalThis as { React?: typeof React }).React = React;
const { PublisherCell, PublisherHeader } = await import("../src/pages/shares/PublisherCell.js");

const realFetch = globalThis.fetch;

type IpUsersReply = { available: boolean; users: Record<string, string[]> };

/** 让 `/admin/api/ip-users` 返回指定内容；传 null 表示请求没有到达 Hub。 */
function stubIpUsers(reply: IpUsersReply | null): void {
  globalThis.fetch = (async () => {
    if (reply === null) throw new TypeError("network down");
    return new Response(JSON.stringify({ code: 200, success: true, msg: "success", data: reply }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

function render(ownerPrefix: string, publisherIp: string | null): string {
  return renderToStaticMarkup(React.createElement(PublisherCell, { ownerPrefix, publisherIp }));
}

function renderHeader(): string {
  return renderToStaticMarkup(React.createElement(PublisherHeader));
}

function tagTexts(markup: string): string[] {
  return [...markup.matchAll(/<span class="ant-tag[^"]*">([^<]*)<\/span>/gu)].map(
    (match) => match[1] ?? "",
  );
}

describe("分享列表的发布者", () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("有人名：显示标识前缀和人名标签，同一 IP 对应多人时每人一个标签", async () => {
    stubIpUsers({ available: true, users: { "10.1.2.3": ["张三", "李四"], "10.9.9.9": ["王五"] } });
    await refreshIpUsers();

    const markup = render("a1b2c3d4", "10.1.2.3");

    assert.match(markup, /<span class="mono">a1b2c3d4<\/span>/u);
    assert.deepEqual(tagTexts(markup), ["张三", "李四"]);
  });

  it("IP 没有匹配：只显示标识前缀，不渲染空标签", async () => {
    stubIpUsers({ available: true, users: { "10.9.9.9": ["王五"] } });
    await refreshIpUsers();

    const markup = render("a1b2c3d4", "10.1.2.3");

    assert.match(markup, /<span class="mono">a1b2c3d4<\/span>/u);
    assert.deepEqual(tagTexts(markup), []);
    assert.doesNotMatch(markup, /ant-tag/u);
  });

  it("历史分享没有发布者 IP：只显示标识前缀，别的 IP 有人名也不会误配", async () => {
    stubIpUsers({ available: true, users: { "10.1.2.3": ["张三"] } });
    await refreshIpUsers();

    const markup = render("a1b2c3d4", null);

    assert.match(markup, /<span class="mono">a1b2c3d4<\/span>/u);
    assert.doesNotMatch(markup, /ant-tag/u);
  });

  it("人员接口不可用或没有到达 Hub：只显示标识前缀", async () => {
    stubIpUsers({ available: false, users: {} });
    await refreshIpUsers();
    const unavailable = render("a1b2c3d4", "10.1.2.3");

    stubIpUsers(null);
    await refreshIpUsers();
    const unreachable = render("a1b2c3d4", "10.1.2.3");

    for (const markup of [unavailable, unreachable]) {
      assert.match(markup, /<span class="mono">a1b2c3d4<\/span>/u);
      assert.doesNotMatch(markup, /ant-tag/u);
    }
  });
});

describe("分享列表的发布者列头", () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("人员接口可用：只有标题和口径说明，没有警告", async () => {
    stubIpUsers({ available: true, users: {} });
    await refreshIpUsers();

    const markup = renderHeader();

    assert.match(markup, /发布者/u);
    assert.match(markup, /aria-label="发布者说明"/u);
    assert.doesNotMatch(markup, /人员标签暂不可用/u);
  });

  it("人员接口不可用或没有到达 Hub：沿用其他页面的「人员标签暂不可用」警告，口径说明仍在", async () => {
    stubIpUsers({ available: false, users: {} });
    await refreshIpUsers();
    const unavailable = renderHeader();

    stubIpUsers(null);
    await refreshIpUsers();
    const unreachable = renderHeader();

    for (const markup of [unavailable, unreachable]) {
      assert.match(markup, /发布者/u);
      assert.match(markup, /aria-label="人员标签暂不可用"/u);
      assert.match(markup, /aria-label="发布者说明"/u);
    }
  });
});
