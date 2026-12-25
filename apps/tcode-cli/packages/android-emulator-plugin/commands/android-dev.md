---
description: Start the Android emulator development loop.
argument-hint: "[goal or issue description]"
skills: android-dev
---

Use the `android-dev` skill for this request:

$ARGUMENTS

离线规则：只使用管理员从离线介质准备好的环境。缺少组件时，列出缺项并交由管理员离线准备；不得安装工具、下载依赖、接受 Android SDK 许可或删除 AVD。

Start with `android_preflight`. If dependencies are missing, follow `skills/android-dev/INSTALL_ENVIRONMENT.md` to list the missing items for administrator offline preparation. Do not install tools, download dependencies, accept SDK licenses, or delete AVDs. Once the offline environment is ready, re-run `android_preflight`, then discover or create the Android project, build offline, launch it in Android Emulator, and verify with a screenshot.
