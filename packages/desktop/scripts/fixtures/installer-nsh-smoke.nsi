Unicode true
Name "TCode installer.nsh smoke"
OutFile "${OUTPUT_FILE}"
InstallDir "$TEMP\tcode-installer-nsh-smoke"
RequestExecutionLevel user
SilentInstall silent

!addincludedir "${NSIS_INCLUDE_DIR}"
!addincludedir "${ELECTRON_BUILDER_NSIS_INCLUDE_DIR}"

!include "LogicLib.nsh"
!ifndef BUILD_UNINSTALLER
  !include "MUI2.nsh"
  !include "StrContains.nsh"
!endif

!define APP_DESCRIPTION "TCode NSIS smoke fixture"
!define APP_FILENAME "TCode"
!define APP_EXECUTABLE_FILENAME "TCode.exe"
!define APP_ID "com.tcode.installer-nsh-smoke"
!define UNINSTALL_REGISTRY_KEY "Software\\TCodeInstallerSmoke\\{7C2A992D-72BB-4F8C-8DF0-0EA8A7B1F1C3}"
; 本夹具从普通 section 调用清理宏；electron-builder 真实卸载器使用 un.* 前缀。
!ifdef BUILD_UNINSTALLER
  !define TCODE_UNINSTALLER_FUNCTION_PREFIX ""
!endif
; 模拟手动启动的覆盖安装（不带 --updated）。
!define isUpdated `1 == 0`
!define allowToChangeInstallationDirectory
!define TCODE_INSTALLER_DEFAULT_LOG_PATH "${DEFAULT_LOG_PATH}"
!define TCODE_INSTALLER_ELEVATED_LOG_PATH "${ELEVATED_LOG_PATH}"
!ifdef FORCE_ELEVATED_INNER
  !define TCODE_INSTALLER_IS_ELEVATED_INNER `1 == 1`
!endif

Var appExe
Var launchLink
Var newStartMenuLink
Var newDesktopLink
Var keepShortcuts

!include "${TCODE_INSTALLER_NSH}"
!define UNINSTALL_FILENAME "uninstaller.exe"
!addplugindir /x86-unicode "${NSIS_PLUGIN_DIR}"
!ifndef BUILD_UNINSTALLER
  !insertmacro customHeader
  !ifdef allowToChangeInstallationDirectory
    !error "customHeader must enable shortcut preservation for manual overwrite"
  !endif
  !insertmacro customPageAfterChangeDir

  Function .onInit
    !insertmacro preInit
  FunctionEnd
!endif

Section
  SetOutPath "$INSTDIR"
  File /oname=TCode.exe "${FIXTURE_EXE}"
  StrCpy $appExe "$INSTDIR\TCode.exe"
  StrCpy $launchLink "$INSTDIR\stale-target.exe"
  StrCpy $newStartMenuLink "$INSTDIR\start-menu.lnk"
  StrCpy $newDesktopLink "$INSTDIR\desktop.lnk"
  StrCpy $keepShortcuts "true"

  !ifdef PRECREATE_SHORTCUTS
    !ifdef STALE_SHORTCUTS
      CreateShortCut "$newStartMenuLink" "$INSTDIR\stale-target.exe" "--stale"
      CreateShortCut "$newDesktopLink" "$INSTDIR\stale-target.exe" "--stale"
    !else
      CreateShortCut "$newStartMenuLink" "$appExe" "--preserved"
      CreateShortCut "$newDesktopLink" "$appExe" "--preserved"
    !endif

    !ifndef BUILD_UNINSTALLER
      Push "$newStartMenuLink"
      Call TCodeReadShortcutTarget
      Pop $R8
      FileOpen $0 "$INSTDIR\read-shortcut-target.txt" w
      FileWrite $0 "$R8"
      FileClose $0
    !endif
  !endif

  !ifndef BUILD_UNINSTALLER
    SetDetailsPrint none
    !insertmacro customInit
    !insertmacro customInstallSectionStarted
    !insertmacro customInstallCleanupStarted
    !insertmacro customInstallCleanupCompleted
    !insertmacro customInstallExtractStarted
    !insertmacro customInstallExtractCompleted
    !insertmacro customInstallShortcutsStarted
    !insertmacro customInstallShortcutsCompleted
    !insertmacro customInstall
  !endif

  FileOpen $0 "$INSTDIR\launch-link.txt" w
  FileWrite $0 "$launchLink"
  FileClose $0

  !ifdef BUILD_UNINSTALLER
    !insertmacro customRemoveFiles
  !endif

  ; customInstall 会向夹具专属注册表键写入 InstallLocation，运行后清理以避免测试残留。
  DeleteRegKey HKCU "Software\TCodeInstallerSmoke"

SectionEnd
