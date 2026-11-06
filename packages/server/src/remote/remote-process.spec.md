# 远端连接与进程结算

SSH、WSL与Docker backend持有本次连接的实际传输资源。取消连接必须让原Promise结算，迟到ready不能复活已释放实例；不更改窗口Host、attachment、owner/lease与workspaceIdentity职责。退出没有状态码时不能当成功，已知signal映射128+信号值，完全未知为255。

WSL身份从无profile shell的哨兵之后读取，忽略其他输出，distro尽量采用系统列表中的规范写法；校验user与HOME，身份和发现探测失败不永久缓存。WSL失败同时保留stdout/stderr中的可读原因，包括UTF16输出。

SSH仅在keyboard-interactive明确提示动态口令或第二因子时判认证不支持；重复问Password仍是普通认证失败，不用轮数猜测。ready后的keepalive失败与握手超时分开。Docker入口可用性保持布尔探测，实际连接保留daemon原始原因，失败缓存可重试。

三个窄错误code沿现Error、Host消息与RPC既有序列化透传，不恢复SourceServer域或新服务。测试区分纯函数/受控进程、回环SSH2真实协议及本机WSL Docker实测；未运行的跨平台或完整远端Agent场景明确列为未验收。

## 同源远端Agent、内置模型配置与随包npm

Windows桌面不内嵌远端平台归档。生产连接仍按应用版本从内网Hub读取原manifest，并按同一组件SHA获取server、Node、Agent和运行资源；CLI显示版本不替代组件身份。远端server与Agent必须来自本次正式源，Node遵守CLI声明版本。SSH、WSL、Docker继续使用原backend、部署锁、component cache和wrapper，不新增运行时或业务状态所有者。

glm组件的`packages`目录是部署所有者管理的固定源，按原一次整目录安装至`~/.tcode/server/agents/glm/packages`。用户插件配置和seed cache仍在CLI storage的`plugins`目录，部署不修改其启用、抑制或用户文件。新归档由构建端严格验证本轮适用插件资源；运行时保留旧Browser-only归档的既有required基线，不维护第二份插件名单。

随包npm以同一glm归档中的`node-runtime/npm`目录交付，使用原installer安装到`~/.tcode/server/agents/glm/node-runtime/npm`。安装发生在Node已部署之后、wrapper及版本/SHA成功标记之前。已有Agent SHA匹配但npm必需入口缺失或被目录替代时，仍沿同一组件修复npm，不重新安装健康的bundle和packages。健康副本检查复用已部署Node，只有四个入口确为普通文件才跳过；不使用backend.exists推断文件类型。读取权限或执行错误继续上抛，不当作健康或无包。

Agent的默认内置模型配置不内嵌在CLI CJS中，必须从同一glm归档的`provider/tcode-builtin.json`安装到`agents/glm/provider/tcode-builtin.json`，沿现CLI入口相对路径读取。它与npm使用同一目录安装机制、健康SHA文件类型修复及旧归档无源兼容规则；存在目录但缺配置、坏类型或读取失败均不能跳过或写成功marker。正式验收不得用测试环境变量指定另一个内置配置来填补发布缺件。

`installDirectory.optionalSource`缺省false，旧调用行为不变。只有显式true且源目录本身确实ENOENT时才兼容跳过旧归档；不删除既有目标npm。有目录但非目录、缺package.json、bin/npm-cli.js、bin/npx-cli.js或LICENSE，以及权限、网络、校验与取消异常均必须失败，不能写成功标记。新归档必须在构建门禁证明这些入口齐全，不能用optional掩盖本轮漏打包。本地上传在原release中检查真实文件；远端下载在已核SHA的原component cache中，用已部署Node读取文件系统错误码，不因POSIX test无法区分权限与不存在而错误跳过。

```mermaid
sequenceDiagram
    participant Desktop as Windows客户端
    participant Hub as 内网Hub静态资源
    participant Installer as 原资源Installer与部署锁
    participant Remote as 远端同一安装根
    Desktop->>Hub: 应用版本manifest
    Hub-->>Installer: 固定组件SHA与archivePath
    Installer->>Remote: 原Node/server/glm与完整packages
    Installer->>Remote: 同组件npm目录检查与安装
    alt 源目录确实ENOENT的旧归档
      Installer->>Installer: 保留旧目录兼容
    else 实际异常
      Installer-->>Desktop: 原始失败，不写成功marker
    end
    Installer->>Remote: 原wrapper及版本/SHA成功标记
```
