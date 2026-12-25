# Windows 资源管理器「在TCode中打开」右键菜单

## 背景及规则

菜单项由应用写入当前 Windows 用户的注册表（HKCU），安装包不预先注册。写入的键有两个，值相同：

- `HKCU\Software\Classes\Directory\shell\TCode.OpenInTCode`（文件夹）
- `HKCU\Software\Classes\Drive\shell\TCode.OpenInTCode`（磁盘根目录）

命令为 `"<TCode.exe>" [开发态的应用入口] --open-workspace "%1"`，开发态的 `process.execPath` 是 Electron，必须带上应用入口，否则菜单只能启动空 Electron。菜单文案随应用语言：zh-CN 为“在TCode中打开”，en-US 为“Open in TCode”。macOS、Linux 不使用本机制。

设置项 `windowsExplorerContextMenuEnabled` 表达用户期望，默认关闭，仅 Windows 桌面端的设置页显示开关，不属于配置备份的可移植设置（注册表是本机状态，不随备份迁移到另一台电脑）。注册表是该设置的投影，设置页开关、启动和语言变更都按设置收敛注册表，不再有第二个写入路径。

### 显式切换

用户在设置页切换开关，Renderer 通过 `IPlatformService.setWindowsExplorerContextMenuEnabled(enabled)` 请求 Main，Main 是注册表与设置落盘的唯一所有者：

- 开启：写入上述两个键。同名键已存在时直接覆盖，菜单以最后一次开启的那个安装为准。
- 关闭：删除上述两个键，不论命令指向哪个安装，因为这是用户在本机上明确的取消操作。删除后必须确认键已不存在，仍存在则按失败处理。键本来就不存在视为成功。
- 注册表操作全部成功后才写入设置，并通知所有窗口刷新设置。任何一步失败都返回失败原因（保留 `reg.exe` 的退出码与错误输出），设置保持原值，设置页给出提示，开关保持原状态。通知窗口失败只记录 warn，不改变切换结果。
- 若注册表已改动而设置写入失败，注册表与设置会暂时不一致，下一次启动按设置值对账收敛。
- 同一进程内的切换请求按调用顺序串行执行，前一次失败不阻塞后一次，连续点击不会让两次注册表操作交错。
- 设置页开关的取值只来自共享设置快照，没有第二份本地状态；操作进行中禁用开关。
- 显式切换不受 `TCODE_SKIP_SYSTEM_INTEGRATION` 约束，该变量只用于阻止启动时的自动写入，不能让用户在设置页的主动操作静默失效。

### 启动与语言变更时的对账

- 设置开启：重写两个键，使可执行文件路径与菜单文案保持最新。
- 设置关闭：只删除命令恰好指向当前可执行文件的键，用来清理旧版本自动注册留下的项。命令指向其他安装的键保持不动，预览版或开发版启动时不会拆掉正式版的注册。命令的比较不区分大小写，读取失败的键按“不属于当前安装”处理。
- 受 `TCODE_SKIP_SYSTEM_INTEGRATION=1` 约束，该变量为 1 时不读也不写注册表。
- 启动时读取设置失败则不对账，因为无法判断用户意图，注册表保持原样。
- 不阻塞启动与语言切换。失败只记录 warn 日志并带上底层错误信息，不弹窗；下一次启动再次收敛。语言变更只在设置开启时刷新文案。

### 打开行为与卸载

菜单触发的冷启动、已运行实例的二次启动和跨窗口激活，打开目录后建立或复用项目的规则见 `packages/services/src/project/project.spec.md`。Windows 普通卸载在受管文件清理成功后由 `build/installer.nsh` 删除上述两个键。清单校验失败与覆盖更新均保留菜单，见 `packages/desktop/desktop-release.spec.md`。

## 所有者及接口

- `desktopWindowsOpenFolderContextMenu.ts` 提供注册、注销、对账三个入口，开关控制器 `createWindowsOpenFolderMenuController`，以及生成命令与注册表操作的纯函数。注册表通过可注入的接口访问，默认实现启动 `reg.exe`，测试用内存实现记录操作，不触碰真实注册表。读取菜单命令用 `reg export`（UTF-16 文件）而不是 `reg query`，用户名含中文时路径也能还原。`reg.exe` 的错误文本随系统语言本地化，并按控制台 OEM 代码页输出（中文系统为 GBK），默认执行器在出现 stderr 时读取 `HKLM\SYSTEM\CurrentControlSet\Control\Nls\CodePage` 的 `OEMCP` 并据此解码，设置页提示与日志才能显示真实原因；探测不到或不认识的代码页退回 UTF-8。
- 通道 `PlatformChannels.SetWindowsExplorerContextMenuEnabled` 为 invoke，请求为布尔值，响应为 `{ success, error? }`。Main 校验请求类型，类型不是布尔值时返回失败且不改动注册表；非 Windows 平台同样返回失败，不依赖 Renderer 只在 Windows 显示开关这一前提。
- 开关控制器在 Main 保存当前期望状态的内存副本，启动时由设置读取，显式切换成功后更新，供语言变更对账使用。

```mermaid
sequenceDiagram
  participant UI as 设置页
  participant Main as Main
  participant Reg as reg.exe
  participant Setting as 设置文件
  UI->>Main: setWindowsExplorerContextMenuEnabled(enabled)
  alt 开启
    Main->>Reg: add 两个键
  else 关闭
    Main->>Reg: delete 两个键，再 query 确认不存在
  end
  alt 注册表操作成功
    Main->>Setting: 写入 windowsExplorerContextMenuEnabled
    Main-->>UI: success
    Main-->>UI: 广播设置已变化
  else 失败
    Main-->>UI: success=false 与原因，设置不变
  end
  Note over Main,Reg: 启动与语言变更：读设置后按“开启则重写、关闭则只清理指向本安装的键”对账
```

## 验收

1. 全新用户首次启动后，两个键都不存在；设置页显示该开关且为关闭。
2. 开启后两个键存在，命令指向当前可执行文件；在 Explorer 的文件夹和磁盘根目录右键都有菜单项；关闭后两个键都消失。
3. 开启状态重启或切换语言后，命令路径与菜单文案是最新的；关闭状态下，旧版本留下且指向本安装的键在启动时被清理，指向其他路径的键保持不动。
4. 路径含空格与中文的文件夹通过菜单打开，冷启动和已运行实例两种情况都建立或复用项目。
5. 注册表写入失败时，设置页提示中文原因，设置值与开关状态不变，日志保留底层错误；中文系统上的 `reg.exe` 错误文本（如“错误: 拒绝访问。”）不出现乱码。
6. `TCODE_SKIP_SYSTEM_INTEGRATION=1` 时启动与语言变更不访问注册表，设置页的显式切换仍然生效。
7. 非 Windows 平台没有该开关，直接调用通道返回失败。
