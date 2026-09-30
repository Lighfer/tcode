# 官方市场本地目录与 Hub 内网市场

## 行为

商店官方市场 `tcode-plugins-official` 只由应用内置播种维护，不再拉取任何远端目录。

- 官方市场没有默认 CDN / git / URL source
- Catalog Auto-Refresh 不对官方市场发起网络请求
- Manual Refresh 跳过官方市场；个人来源仍按原 source 刷新
- 已落盘的退役 Z.ai CDN source 与 `cdn-marketplace.json` 分片在 ensure 时改写/删除，不继续混入公开目录
- 后续自建仓库通过 Personal Source（git / GitHub / URL / 本地目录）添加，不占用官方市场 id

## Hub 内网市场

`tcode-hub` 是第二个默认登记的市场，source 为客户端服务端点上的 `/marketplace/marketplace.json`
（清单由内网 Hub 提供，契约见 `apps/tcode-hub/hub.spec.md`）。

- 展示：与官方市场同属商店「公开」分段（Featured 只来自官方市场），不可移除。
- 登记：`ensureDefaultPluginMarketplaces` 缺失时补种；记录仍是自动补种的形态
  （source 的路径为 Hub 清单路径）而服务端点已变化时，改写 source 并清空 `lastUpdated` 与刷新失败，
  因为旧清单里的 zip 地址仍指向旧端点；用户手工指向其它地址的记录不改动；
  服务端点配置非法时不补种，也不影响其它市场。
- 拉取：进入商店页（`getPluginsOverview`）时按需刷新，仅在没有缓存或缓存超过 1 分钟时请求；
  失败记录为刷新失败，并在 5 分钟内不再重试；商店最多为此多等 4.5 秒，
  Hub 不可达只影响 Hub 插件列表，不影响商店其它内容。同一存储目录的并发刷新共用一次请求。
- 下载：zip 来源默认要求 HTTPS；http 只放行回环地址与服务端点同源地址（即 Hub 自身），
  其它内网 http 地址一律拒绝，避免第三方市场借插件下载探测内网。`sha256` 校验对所有来源强制执行。

## 内置插件作者

随包内置插件的作者统一为 `TCode`，且不带外部主页链接：

- 官方市场条目：`OFFICIAL_PLUGIN_DEFINITIONS[].listing.author`
- 插件 manifest：`packages/*/.tcode-plugin/plugin.json` 的 `author`

`node-repl-host` 没有 listing、不进入市场，但已安装列表仍展示其 manifest 作者，所以 manifest 与 listing 必须保持一致。
作者只用于展示与搜索，不参与官方插件判定。

## 所有者

`ensureDefaultPluginMarketplaces` 是官方与 Hub 默认 known record 的唯一写入入口：
官方记录缺失时登记 bundled source，已有远端 source 时改写成 bundled 并清掉刷新失败；
Hub 记录的补种与改写由 `reconcileHubMarketplaceRecord` 完成。

`rebuildOfficialMarketplaceSync` 是官方合并目录的唯一写入入口，只读 bundled 分片。

`updateMarketplace` 对官方 id 直接跳过，不走 `addMarketplace` 的远端拉取。

`refreshHubMarketplaceIfStale`（Bootstrap 协议层）是 Hub 清单按需刷新的唯一入口，经 `updateMarketplace` 落盘。

## 验收

- 新安装的 `known_marketplaces.json` 官方记录 source 为 `{ source: "bundled" }`，并包含指向服务端点的 `tcode-hub` 记录
- 旧记录若仍指向 `cdn-zcode.z.ai/.../official-plugin/marketplace.json`，下次 ensure 后改为 bundled，且公开目录不再出现 CDN 插件
- 进入商店页或点顶栏刷新都不会请求 Z.ai 官方目录；唯一的自动请求是服务端点上的 Hub 清单
- 用户仍可添加个人 git/URL 市场，供后续自建仓库接入
- Hub 上发布的插件可在商店安装；包被篡改或替换后旧清单的下载被拒绝
- 商店与插件详情中所有随包内置插件（含已安装列表里的 Node Repl Host）的开发者显示 `TCode`
