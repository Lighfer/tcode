# Android Emulator 插件离线环境规则

## 范围与所有者

本规格约束 `apps/tcode-cli/packages/android-emulator-plugin` 的随包技能、命令、说明和 MCP 工具提示，以及仅在本地执行的 Android 环境预检与 Gradle 选择。

- 管理员或用户负责从离线介质准备 Android SDK、JDK、模拟器、系统镜像和 Gradle；插件不安装、不下载、不接受 SDK 许可，也不修改系统环境。
- `src/providers/sdk.ts` 是已安装 SDK 与工具解析的唯一入口，只接受工作区之外的可信可执行文件。
- `src/providers/offline-gradle.ts` 是离线 Gradle 选择入口。它先匹配 `gradle-wrapper.properties` 对应的已解压发行版缓存，再回退到受控路径中的本地 `gradle`。
- `src/providers/preflight.ts` 只做本地诊断。缺少组件时保留 `ok: false` 与缺失项，并提示将缺项报告给管理员离线准备。
- 随包技能和工具提示是模型可见契约，必须与实际运行代码保持一致。

## 行为规则

- 运行时不主动访问网络。构建始终向 Gradle 传入 `--offline`，不执行可能下载发行版的 Gradle wrapper，也不运行 `gradle wrapper`。
- 离线 Gradle 只来自两个位置：工作区外可信路径中的本地 `gradle`，或 `GRADLE_USER_HOME`（默认 `~/.gradle`）下 `wrapper/dists` 中与项目 wrapper 配置匹配的已解压发行版。
- 仅有 `gradlew`、`gradlew.bat` 或工作区同名可执行文件不算 Gradle 已就绪；预检不得执行它们。
- 保留现有 SDK 根目录、`adb`、`emulator`、`sdkmanager`、`avdmanager`、Java、AVD 与设备检查，以及“就绪 USB 设备可跳过仅模拟器必需项”的判定。
- 缺少任何依赖时明确报告缺项，交由管理员从离线介质准备。不得给出 Homebrew、winget、`sdkmanager` 安装或许可命令，也不得绕过工作区 `adb` 防护。
- 仅在已安装系统镜像且用户明确需要新模拟器时创建 AVD；不得覆盖或删除已有 AVD，不得擅自接受许可或密码。

## 状态与时序

```mermaid
sequenceDiagram
    participant U as 用户或模型
    participant P as android_preflight
    participant G as 离线 Gradle 选择
    participant A as 管理员离线准备
    U->>P: 运行本地诊断
    P->>P: 检查既有 SDK、工具、Java、目标与 Android 项目
    P->>G: 查找可信本地 Gradle 或匹配的已解压缓存
    G-->>P: 返回可用路径或缺失
    alt 必需项全部就绪
        P-->>U: ok=true，继续构建或运行
    else 存在缺项
        P-->>U: ok=false，列出缺失项与离线准备要求
        U->>A: 报告缺项，由管理员从离线介质准备
        A-->>U: 组件就绪后重新运行 android_preflight
    end
```

## 失败语义

- 没有可用的主机 Android 环境时，`android_preflight` 必须返回 `ok: false`，不能伪造成功。
- 工作区内的同名 `adb`、`gradle` 或其他可执行文件必须被跳过，不能被执行。
- 只有 wrapper 脚本而没有本地 Gradle 或匹配的解压缓存时，Gradle 检查失败；构建给出明确缺项错误，不自动下载发行版或依赖。
- 缺少 SDK 组件、Java、Gradle 或系统镜像时，文档与工具提示只报告缺项并交由管理员离线准备；不自动安装、接受许可、外联或删除 AVD。

## 验收

- 静态资源回归检查技能、命令、说明与插件清单不存在在线安装命令，并包含离线缺项报告、管理员准备、`--offline` 与工作区 `adb` 防护规则。
- 隔离环境预检断言：缺少主机工具时返回失败且不执行工作区 `adb`；仅有 wrapper 脚本时 Gradle 未就绪；准备匹配的解压缓存后 Gradle 就绪。
- 保留现有工具安全测试，继续验证 SDK 工具优先于工作区同名文件、工作区内 SDK/JDK 被拒绝、Java 脚本需要已校验 JDK。
- 本任务不要求真实 Android SDK、模拟器或 Gradle 构建；构建产物与集中门禁由主代理验收。
