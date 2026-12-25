---
name: android-dev
description: Build, run, inspect, and lightly automate Android apps with the android-emulator MCP tools.
---

# Android Dev

Use this skill when the user wants you to create, modify, build, run, debug, screenshot, or inspect an Android app in the desktop Android Emulator or on a USB-connected Android device.

## 离线环境规则（必须遵守）

- 本技能只使用管理员从离线介质准备好的 Android SDK、JDK、Gradle、模拟器和系统镜像。
- 不得运行 Homebrew、winget、`sdkmanager` 的安装、下载或许可子命令，不得访问网络、自动接受 Android SDK 许可、擅自修改系统环境或删除 AVD。
- `android_preflight` 只做本地诊断。缺少组件时，列出缺项并交由管理员从离线介质准备，不得尝试自动安装或绕过缺失检查。
- 构建始终使用 `--offline`，只允许本机可信的 `gradle`，或 `GRADLE_USER_HOME`（默认 `~/.gradle`）下 `wrapper/dists` 中与项目 `gradle-wrapper.properties` 匹配的已解压发行版。不得执行可能下载发行版的 Gradle wrapper 引导程序。
- 不得执行工作区内的同名 `adb`，也不得通过解释器或脚本包装绕过检查。已安装 SDK 的 `adb` 必须位于工作区之外。
- 仅在已有系统镜像且用户明确需要新模拟器时创建新 AVD。不得覆盖或删除已有 AVD。

## TCode Tool Names

This skill assumes the MCP server is configured in tcode as `android_emulator`. In tcode, MCP tools are exposed to the model as `mcp__android_emulator__<tool>`.

If the server is configured with a different name, use the corresponding visible `mcp__<server>__...` tool names from the active tcode tool list.

## Default Workflow

For a device-list request (including "use adb to list connected devices"), use
`mcp__android_emulator__android_list_devices` or an installed SDK adb outside the
workspace through Shell. No project discovery, build, or environment installation
is needed unless the user asks for it. MCP is optional. Use `android_preflight`
for diagnostics when available. Never execute a workspace adb executable.

1. When using the MCP workflow, call `mcp__android_emulator__android_preflight` first.
   - If the required environment is not ready, follow `INSTALL_ENVIRONMENT.md` to list missing items for administrator offline preparation. Do not install tools, download dependencies, accept Android SDK licenses, modify system settings, wipe emulator data, or delete AVDs.
   - After the administrator has prepared the missing components offline, re-run `android_preflight` before continuing. Missing emulator-only checks do not block a selected ready USB device target.
2. Discover the project with `mcp__android_emulator__android_discover_project`.
   - If no Android project exists and the user wants a new app, call `mcp__android_emulator__android_create_app`.
   - Prefer editing Kotlin/Compose files directly after project creation.
   - `mcp__android_emulator__android_create_app` refuses to overwrite generated files by default; only pass `overwrite: true` after explicit user confirmation.
   - Read `warnings` in the discovery result before building. Fix `gradle.properties` and `local.properties` locally when possible, and report missing Gradle as an offline dependency.
3. Build and launch with `mcp__android_emulator__android_build_and_run`.
   - Pass `module`, `variant`, or `applicationId` when discovery is ambiguous.
   - Use a selected `serial` when the user wants a specific USB device or emulator. Use `mcp__android_emulator__android_start_emulator` only when a new GUI emulator is needed, then pass its returned `serial` to follow-up tools.
   - Read the returned `output` first for compile errors; use the returned log path only when more detail is needed.
4. Verify the app visually with `mcp__android_emulator__android_screenshot`.
5. For runtime checks, use `mcp__android_emulator__android_open_url`, `mcp__android_emulator__android_launch_app`, `mcp__android_emulator__android_terminate_app`, and `mcp__android_emulator__android_logs`.
6. For UI automation, call `mcp__android_emulator__android_ui_status` first.
   - Prefer `mcp__android_emulator__android_ui_describe` or `mcp__android_emulator__android_ui_resolve` before tapping coordinates.
   - `mcp__android_emulator__android_ui_tap`, `mcp__android_emulator__android_ui_swipe`, `mcp__android_emulator__android_ui_type_text`, and `mcp__android_emulator__android_ui_keyevent` use ADB/UI Automator based backends.
   - If UI automation is unavailable, continue with build/run/screenshot checks and say UI automation is unavailable.

## Tool Notes

- This MVP intentionally uses Android Emulator's own desktop window for rendering. Do not create or expect a custom emulator window.
- `mcp__android_emulator__android_preflight` is a pure local diagnostic check. Use `INSTALL_ENVIRONMENT.md` to report missing dependencies for administrator offline preparation.
- The target MCP tools accept `serial` for a specific USB device or emulator and `avd` for the fallback emulator to start only when no target is ready. `mcp__android_emulator__android_start_emulator` starts a new GUI emulator and does not reuse existing targets.
- Android MCP tools provide convenient adb operations, but are optional. Shell can use an installed SDK adb outside the workspace, including operations not covered by MCP. Bash blocks workspace-controlled adb paths; never work around that check using an interpreter or a script wrapper. Normal project builds and scripts remain available.
- `mcp__android_emulator__android_create_app` generates a minimal Kotlin + Jetpack Compose app suitable for model-driven iteration.
- `mcp__android_emulator__android_build_app` only builds, always with `--offline`, using a trusted local `gradle` or an extracted distribution matching the project's Gradle wrapper cache. It never executes the wrapper bootstrap or downloads Gradle. `mcp__android_emulator__android_build_and_run` builds the same way, reuses the selected Android target by serial or starts a GUI emulator when needed, installs, and launches the app.
- Android SDK path, default AVD, API level, build-tools version, system image variant/ABI, and JDK major version come from plugin user config and are exposed to the MCP server as `ANDROID_PLUGIN_*` environment variables.

## Project Requirements

When creating or repairing a project manually, make sure these files exist before building:

- `settings.gradle` or `settings.gradle.kts`
- root `build.gradle` or `build.gradle.kts`
- `app/build.gradle` or `app/build.gradle.kts`
- `gradle.properties` with `android.useAndroidX=true`
- `local.properties` with `sdk.dir=<Android SDK path>` when the SDK is not otherwise discoverable
- a trusted `gradle` outside the workspace on `PATH`, or an extracted Gradle distribution under `GRADLE_USER_HOME/wrapper/dists` matching `gradle/wrapper/gradle-wrapper.properties`

## Build Troubleshooting

- If Gradle reports `android.useAndroidX property is not enabled`, create or update `gradle.properties` with `android.useAndroidX=true`.
- If `android_preflight` reports `Gradle` as `not found`, follow the offline Gradle section in `INSTALL_ENVIRONMENT.md` and report the missing local Gradle or extracted wrapper cache for administrator offline preparation. Do not download Gradle or modify the Android SDK.
- If `android_preflight` reports no AVDs but a USB device is ready, continue by passing that device `serial` to target tools.
- If Gradle cannot find the Android SDK, create `local.properties` in the Android Gradle root with `sdk.dir=<Android SDK path>`.
- Missing wrapper files do not block a build when a trusted local `gradle` is ready. Never generate a wrapper or run a wrapper bootstrap that may download a distribution. If neither local Gradle nor a matching extracted cache exists, report the missing Gradle for offline preparation.
- If `sdkmanager` or `avdmanager` cannot find Java, verify `JAVA_HOME` points to a preinstalled JDK matching `ANDROID_PLUGIN_JDK_MAJOR`. Otherwise report missing Java for administrator offline preparation; do not edit shell startup files or create system symlinks automatically.
- If Android SDK licenses are not accepted, stop and report the license gap to the user or administrator. Never accept Android SDK licenses automatically.
- On Windows, if emulator acceleration is unavailable, ask the user or administrator to enable virtualization/WHPX or finish setup for the already installed emulator driver, then rerun `android_preflight`. Do not download drivers.
- If the configured system image, platform, build-tools, or platform-tools are missing, report the exact missing SDK component for administrator offline preparation. Do not download or switch images automatically.

## Extension Point

The Android backend is deliberately isolated. P0 uses preinstalled Android SDK tools, ADB/UI Automator, and offline Gradle. Future backends can map the same public operations to Android Studio semantic tools, a UI Automator helper APK, Appium/uiautomator2, or another automation bridge without changing the skill workflow.
