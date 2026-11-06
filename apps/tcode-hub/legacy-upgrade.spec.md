# 旧桌面版本升级兼容

- 最低支持真实生产版TCode 0.0.6升级到0.0.8。Hub保持原electron-updater generic静态更新源，不要求旧客户端新增API、Header或登录。
- 正式地址固定`http://192.168.9.164:51234/`；Hub升级保持原数据库、模型、分享、消息和插件资产。本轮交付部署及发布文件，不擅自覆盖生产服务器。
- 安装包和blockmap先就绪，`latest.yml`/`preview.yml`最后原子发布。旧清单引用文件保留到新清单发布且验证完成。path、files、sha512、size、版本和说明被旧解码器接受。
- Hub不实现Range的原规则保持；旧版实际差分必须能回退整包，完整字节和sha512一致。真实验证发现不兼容时先更新规格再修复原静态路径，不另起更新服务。
- 根和desktop production版本同步0.0.8，安装身份与个人数据保持。stable/preview均能发现正式更新，较新版本不降级；Preview测试包不自动更新的原边界保留。

```mermaid
sequenceDiagram
  participant Admin as 管理员
  participant Hub as Hub静态资产所有者
  participant Old as 0.0.6原更新器
  participant Install as 原安装器
  Admin->>Hub: 先发布安装包及blockmap
  Admin->>Hub: 最后发布latest/preview清单
  Old->>Hub: 原清单请求
  Hub-->>Old: 兼容清单及sha512
  Old->>Hub: 差分或完整下载
  Hub-->>Old: 原完整文件响应
  Old->>Old: 回退与完整性检查
  Old->>Install: 原重启安装路径
  Install-->>Old: 0.0.8及原数据根
```

验收使用保留的真实0.0.6生产包/更新器：更高版本发现、下载/失败重试、差分回退、完整sha512及原数据保持。重启安装需要隔离Windows环境；Sandbox占用时如实报告执行范围，不以模拟冒充安装成功。旧Hub数据库拷贝到本轮隔离目录验证迁移，旧控制严格解码兼容。

交付最新Windows x64生产安装包、blockmap、latest.yml、preview.yml；linux/arm64 Hub离线部署包、校验值及中文发布说明。ARM硬件、模拟运行与静态验证分别说明。最后执行根typecheck、lint、架构、源码完整枚举、Hub/UI/实际客户端及打包零外联。临时文件仅在`.agent-runtime`。
