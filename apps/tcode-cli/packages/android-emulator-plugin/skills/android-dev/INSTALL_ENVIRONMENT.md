# Android Environment Offline Preflight

## 离线环境规则（必须遵守）

- 本技能仅使用管理员从离线介质准备好的 Android SDK、JDK、Gradle、模拟器和系统镜像。
- 不得运行 Homebrew、winget 或 `sdkmanager` 的安装、下载或许可子命令，不得访问网络、自动接受 Android SDK 许可、修改系统环境或删除 AVD。
- `android_preflight` 只做本地诊断。缺少组件时，列出缺失项并交由管理员从离线介质准备；不要尝试自动安装、下载依赖或绕过缺失检查。
- Gradle 构建始终使用 `--offline`。仅使用受控路径中的本地 `gradle`，或 `GRADLE_USER_HOME`（默认 `~/.gradle`）下 `wrapper/dists` 中与项目 `gradle-wrapper.properties` 匹配的已解压发行版；不得执行 Gradle wrapper 引导程序，也不得生成新的 wrapper。
- 不得执行工作区内的同名 `adb`，也不得用解释器或脚本包装绕过该限制。已安装 SDK 的 `adb` 必须位于工作区之外。
- 仅在已安装系统镜像且用户明确需要新模拟器时创建新 AVD。不得覆盖或删除已有 AVD。

Use this procedure only when `android_preflight` reports missing components. The goal is to identify missing dependencies, report them to the user for administrator offline preparation, and return to MCP tools after the administrator provides them. Do not call removed setup tools such as `android_ensure_environment`.

## Configurable Defaults

The plugin manifest exposes the Android SDK path, default AVD, JDK major version,
Android API level, build-tools version, and system image variant/ABI as user
config. TCode/OpenCLI passes those values to the MCP server as `ANDROID_PLUGIN_*`
environment variables, and `android_preflight` reports the effective defaults.

Use those configured values instead of inventing versions. The documented fallback defaults are:

- `ANDROID_PLUGIN_JDK_MAJOR=17`
- `ANDROID_PLUGIN_API_LEVEL=35`
- `ANDROID_PLUGIN_BUILD_TOOLS_VERSION=35.0.0`
- `ANDROID_PLUGIN_SYSTEM_IMAGE_VARIANT=default`
- `ANDROID_PLUGIN_SYSTEM_IMAGE_ABI=` for host-based auto selection

The optional AVD device profile defaults to `medium_phone`.

## Offline Diagnostics

- Run `android_preflight` first. It only checks already installed local tools,
  configured SDK paths, existing AVDs, and connected targets.
- Keep diagnostics local and read-only. Do not run package managers, Android SDK
  package installation or license commands, wrapper bootstrap scripts, or any
  command that needs network access.
- If a command asks for a password, administrator permission, or Android SDK
  license acceptance, stop and report it to the user or administrator. Never
  confirm on the user's behalf.
- Do not create, overwrite, or delete AVDs automatically. A ready USB device
  satisfies target readiness without an AVD.
- After the administrator prepares the missing components from offline media,
  re-run `android_preflight` and continue from the latest result.

## Missing Dependency Report

| Missing check                                 | Meaning                                                                                      | Administrator offline preparation                                                                                                                                       |
| --------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Android SDK root`                            | No configured or standard SDK directory was found.                                           | Provide an already prepared Android SDK and set `ANDROID_PLUGIN_SDK_PATH`, `ANDROID_HOME`, or `ANDROID_SDK_ROOT`.                                                       |
| `adb`, `sdkmanager`, `avdmanager`, `emulator` | A preinstalled SDK component is missing outside the workspace.                               | Provide the matching platform-tools, command-line tools, or emulator component from offline media. Never substitute a workspace executable.                             |
| `Java`                                        | No preinstalled JDK matching `ANDROID_PLUGIN_JDK_MAJOR` was found.                           | Provide the required JDK offline and point `JAVA_HOME` to its installation.                                                                                             |
| `Gradle`                                      | Neither a trusted local `gradle` nor a matching extracted wrapper distribution is available. | Provide a trusted local `gradle` outside the workspace, or extract the matching distribution into the Gradle wrapper cache. Do not let a wrapper bootstrap download it. |
| `Android Virtual Devices`                     | No existing AVD is available.                                                                | Only when an emulator is actually needed, create an AVD from an already installed system image after user confirmation. Never delete existing AVDs.                     |
| `Emulator acceleration`                       | Windows virtualization or WHPX may be unavailable.                                           | The user or administrator should enable virtualization/WHPX or finish existing offline driver setup.                                                                    |
| `ADB devices`                                 | No ready target is connected.                                                                | Connect a USB device with debugging enabled or start an already configured emulator. Zero devices is acceptable before starting an emulator.                            |

## Offline Gradle Selection

`android_build_app` and `android_build_and_run` always pass `--offline`. They
select Gradle in this order:

1. An extracted distribution under `GRADLE_USER_HOME` (default `~/.gradle`) that
   matches the project's `gradle/wrapper/gradle-wrapper.properties`.
2. A trusted local `gradle` executable found outside the workspace.

The wrapper cache layout is:

```text
<GRADLE_USER_HOME or ~/.gradle>/wrapper/dists/<gradle-version-(bin|all)>/<cache-dir>/gradle-<version>/bin/gradle(.bat)
```

The plugin never executes `gradlew` or `gradlew.bat`, never generates a wrapper,
and never downloads a Gradle distribution. If neither source is available,
report the missing Gradle dependency for administrator offline preparation.

`--offline` also requires the project's Maven, AndroidX, and plugin dependencies
to already exist in the local Gradle cache. Missing dependencies must be prepared
offline by the administrator; do not remove `--offline` or enable network access.

## Local Project Configuration

Generated projects include `gradle.properties` and create `local.properties` when
the plugin can detect the SDK root. For an existing project, local configuration
edits are allowed:

- Set `android.useAndroidX=true` in `gradle.properties` when AndroidX or Compose
  dependencies are used.
- Set `sdk.dir=<preinstalled Android SDK path>` in `local.properties` when Gradle
  cannot infer the SDK from the environment.
- If the project has `gradle/wrapper/gradle-wrapper.properties` but no matching
  extracted distribution, report the missing cache to the administrator. Do not
  generate a new wrapper or download a distribution.

## Final Verification

Re-run `android_preflight`, then continue when the host OS, SDK root, `adb`,
`sdkmanager`, Java, offline Gradle, and at least one target path are ready. A
ready USB device satisfies target readiness without an AVD. For emulator
workflows, also require `emulator`, `avdmanager`, at least one AVD, and on
Windows a passing `Emulator acceleration` check before starting the emulator. It
is acceptable for `ADB devices` to show zero devices before an emulator is
started.

If any required check is still missing, stop and report the exact missing items
for administrator offline preparation. Never install components, download
dependencies, accept licenses, access the network, or delete existing AVDs to
force the check to pass.
