# 已安装插件登记的完整性封印

适用范围：用户级插件存储根下的 `installed_plugins.json`。“已安装”以安装事务写出的记录为准：手写的记录、被改动的版本，
以及缓存里被替换的插件清单，不能被插件市场显示为已安装，也不能被运行时加载。

## 封印内容

安装器在 `cacheMarketplacePlugin` 落盘记录时计算 `integrity`（SHA-256 十六进制），输入依次为：固定前缀
`tcode-installed-plugin/v1`、插件 id、版本、插件清单文件内容的 SHA-256；各项以换行连接。清单文件按加载器同样的
优先级选取（`.tcode-plugin`、`.zcode-plugin`、`.claude-plugin`、`.codex-plugin`），摘要取安装完成后缓存目录里的
实际文件，此时登记尚未落盘，所以直接读刚激活的目标目录，不经过崩溃恢复的读取路径。登记文件顶层写入
`integrityVersion: 1`，表示该文件由带封印的安装器写出，其中每条记录都必须通过校验。

封印无法生成（清单缺失或读取失败）时安装直接失败并回滚本次目录激活，不写出“已安装却不可见”的记录。

### 能发现与不能发现的情况

- 能发现：手写的记录、记录的 id 或版本被改、缓存里的插件清单被替换。
- 不能发现：插件目录里清单以外的文件被替换；封印没有只有安装器知道的密钥，读懂本规格并重新计算摘要的本机进程
  可以伪造记录；删掉顶层 `integrityVersion` 会让整个文件退回旧规则。目录内容的完整性仍依赖安装时对来源包的
  长度与 SHA-256 校验。若需要抵御本机写入者，应另行限制该目录的写权限，不在本规格范围内。

## 读取规则

- `listInstalledPluginRecords` 是“已安装”的唯一读取入口。顶层有 `integrityVersion: 1` 时，缺少 `integrity`、
  清单读不到或摘要不符的记录被排除，不进入市场的已安装列表和运行时发现；每条被排除的记录给出原因。
  `inspectInstalledPluginRecords` 在同一规则下同时返回被排除的记录及原因。
- 顶层没有 `integrityVersion` 的文件是旧版本写出的登记，整体沿用旧规则读取，避免升级后所有插件同时变成未安装。
- 插件发现把被排除的记录作为诊断返回：代码 `plugin_installed_record_untrusted`，级别 warning，消息写明插件 id、
  原因和“请在插件市场重新安装”，不静默丢弃。适配层没有注入日志器，诊断是唯一的可见通道。
- 插件市场的详情读取也走同一视图，被排除的插件按未安装处理。
- 桌面宿主 `packages/services` 里独立读取登记的两处（技能、命令列表使用的 `installedPluginRoots`，以及子代理列表）
  使用同一规则，避免列表里出现运行时不会加载的插件；它们用异步版本，只读，不产出诊断。
- 安装与卸载读取原始记录，被排除的记录不会因为一次无关的安装或卸载被悄悄删除。

封印算法与读取规则的唯一所有者是 `packages/shared/src/node/installedPluginIntegrity.ts`（经 `@tcode/shared/node` 导出）：
适配层的安装器、发现与诊断，以及宿主服务层的读取都只调用它，不各自实现“已安装”的判断。

## 卸载规则

卸载只处理通过校验的记录。带 `removeCache` 的卸载会按记录里的 `installPath` 递归删除目录，手写或被改动的记录携带的
路径不可信；被排除的记录原样留在登记里，找不到可信记录时卸载返回“未找到”，重新安装同一插件会覆盖它。
可信记录卸载成功后，还会回收该插件缓存根目录下的旧版本目录，回收根只由市场名和插件名计算，不取自登记路径，
规则见 `plugin-cache-retention.spec.md`。

## 写入规则

- 安装、更新写入记录时同时写入新的 `integrity`；重新安装同一插件即修复被排除的记录。
- `saveInstalledPlugins` 写文件时设置 `integrityVersion: 1`。写入前文件还是旧版本登记时，为仍缺少封印、且清单可读的
  记录补写封印（一次性迁移，此后新增的无封印记录都会被排除）；清单缺失的旧记录不补封，保持原样。写入前文件已带
  `integrityVersion` 时，缺少封印的记录保持原样，不替它们补封，避免把手写记录变成可信记录。
- 旧版本客户端读写带封印的文件时会丢弃顶层标记并保留各记录的 `integrity`，整体回到旧规则，不会破坏记录；
  新版本下一次写入时重新补封并恢复标记。

```mermaid
sequenceDiagram
  participant Installer as 安装器
  participant Registry as installed_plugins.json
  participant Reader as listInstalledPluginRecords
  participant Market as 市场与运行时
  Installer->>Registry: 写记录与 integrity，顶层 integrityVersion=1
  Market->>Reader: 读取已安装
  Reader->>Registry: 读取记录
  Reader->>Reader: 逐条读清单并重算摘要
  alt 摘要一致
    Reader-->>Market: 已安装
  else 缺少封印或摘要不符
    Reader-->>Market: 排除，并附诊断
  end
```

## 验收

- 安装一个目录来源插件后，记录带 `integrity`，顶层有 `integrityVersion: 1`，列表里能看到它。
- 向已带标记的登记手写一条没有 `integrity` 的记录：不出现在已安装列表，发现结果带 `plugin_installed_record_untrusted`；
  之后再次写入登记，该手写记录仍保留在文件里，仍被排除。
- 改动已安装插件的清单内容、记录的版本或 id：该记录被排除；还原或重新安装后恢复。
- 旧版本登记（没有顶层标记）读取结果与原先一致；经一次写入后，清单可读的记录被补封并仍可见，清单缺失的记录被排除。
- 对被排除的记录执行带 `removeCache` 的卸载：返回未找到，记录指向的目录与登记内容都不变。
- 技能、命令与子代理列表：带标记的登记里，手写或被改动的插件不出现；旧版本登记照常出现。
- 回归测试：适配层 `installed-integrity.test.ts`（登记、安装、卸载、发现诊断），共享层
  `packages/shared/src/node/installedPluginIntegrity.test.ts`（算法与读取规则，同步与异步一致），服务层
  `packages/services/test/installedPluginIntegrityReaders.test.ts`；真实客户端另验证手写记录、改清单与重新安装三条路径。
