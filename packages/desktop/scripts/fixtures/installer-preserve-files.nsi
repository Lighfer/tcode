Unicode true
Name "TCode preserve-files smoke"
OutFile "${OUTPUT_FILE}"
InstallDir "$TEMP\tcode-preserve-files-smoke"
RequestExecutionLevel user
SilentInstall silent

!addincludedir "${NSIS_INCLUDE_DIR}"
!addincludedir "${ELECTRON_BUILDER_NSIS_INCLUDE_DIR}"
!addplugindir /x86-unicode "${NSIS_PLUGIN_DIR}"
!include "LogicLib.nsh"

!define APP_FILENAME "TCode"
!define APP_EXECUTABLE_FILENAME "TCode.exe"
!define APP_ID "com.tcode.preserve-files-smoke"
!define UNINSTALL_REGISTRY_KEY "Software\\TCode\\InstallerPreserveFilesSmoke"
!define isUpdated `1 == 1`
!ifdef BUILD_UNINSTALLER
  !define TCODE_UNINSTALLER_FUNCTION_PREFIX ""
!endif

Var appExe
!ifndef BUILD_UNINSTALLER
  Var installationDir
!endif

!include "${TCODE_INSTALLER_NSH}"
!define UNINSTALL_FILENAME "uninstaller.exe"
!ifndef BUILD_UNINSTALLER
  !insertmacro customHeader

  Function .onInit
    !insertmacro preInit
  FunctionEnd
!endif

Section
  SetOutPath "$INSTDIR"
  File /oname=TCode.exe "${FIXTURE_EXE}"
  StrCpy $appExe "$INSTDIR\TCode.exe"
  !ifndef OMIT_MANIFEST
    FileOpen $0 "$INSTDIR\.tcode-install-manifest" w
    FileWrite $0 "TCode.exe$\r$\n"
    FileWrite $0 "owned-by-tcode.txt$\r$\n"
    !ifdef NORMALIZED_SLASH_DUPLICATE
      CreateDirectory "$INSTDIR\nested"
      FileOpen $1 "$INSTDIR\nested\owned-slash.txt" w
      FileWrite $1 "old slash payload"
      FileClose $1
      FileWrite $0 "nested/owned-slash.txt$\r$\n"
      FileWrite $0 "owned-by-tcode.txt$\r$\n"
      !ifdef RECOVERY_TEST
        ; 仅快照备份场景加入越界项，验证旧版迁移时不会把它写入重写清单。
        FileWrite $0 "../user-data.txt$\r$\n"
      !endif
    !endif
    !ifdef SELF_MANIFEST
      FileWrite $0 ".tcode-install-manifest$\r$\n"
    !endif
    !ifdef UNTERMINATED_MANIFEST
      ; 末行缺少 CRLF，模拟写入中断留下的截断清单。
      FileWrite $0 "fixture.exe$\r$\nxx"
    !endif
    FileClose $0
  !endif
  !ifdef FAIL_DELETE
    ; 保持句柄打开，模拟 Windows 拒绝删除清单内受管文件。
    FileOpen $0 "$INSTDIR\owned-by-tcode.txt" w
    FileWrite $0 "old app payload"
  !else
    FileOpen $0 "$INSTDIR\owned-by-tcode.txt" w
    FileWrite $0 "old app payload"
    FileClose $0
  !endif
  FileOpen $0 "$INSTDIR\user-data.txt" w
  FileWrite $0 "keep me"
  FileClose $0
  !ifdef RECOVERY_TEST
    FileOpen $0 "$INSTDIR\TCode.exe" w
    FileWrite $0 "old application payload"
    FileClose $0
    InitPluginsDir
    File /oname=$PLUGINSDIR\old-cleanup.exe "${OLD_CLEANUP_EXE}"
    !ifdef TRAILING_INSTDIR_SLASH
      StrCpy $installationDir "$INSTDIR\"
    !else
      StrCpy $installationDir "$INSTDIR"
    !endif
    !ifdef BACKUP_FAILURE
      ; 先备份主程序，再用独占句柄阻止下一项复制，验证半份备份不能用于恢复。
      System::Call 'kernel32::CreateFileW(w "$INSTDIR\owned-by-tcode.txt", i 0x80000000, i 0, p 0, i 3, i 0, p 0) p.R8'
    !endif
    !insertmacro customOldUninstallPrepare
    !ifdef BACKUP_FAILURE
      System::Call 'kernel32::CloseHandle(p R8)'
    !endif
    !ifdef NORMALIZED_SLASH_DUPLICATE
      System::Call 'kernel32::CopyFileW(w "$INSTDIR\.tcode-install-manifest", w "$INSTDIR\rewritten-manifest.txt", i 0)'
    !endif
    FileOpen $8 "$INSTDIR\backup-dir.txt" w
    FileWrite $8 "$TCodeCleanupBackup"
    FileClose $8
    OneMoreAttempt:
    !ifdef OLD_CLEANUP_IS_UNINSTALLER
      ; 独立卸载器通过 _?= 指定安装目录，避免自我复制后提前返回 0。
      ExecWait '"$PLUGINSDIR\old-cleanup.exe" /S _?=$INSTDIR' $R0
    !else
      ExecWait '"$PLUGINSDIR\old-cleanup.exe" /S /D=$INSTDIR' $R0
    !endif
    !ifdef RESTORE_FAILURE
      CreateDirectory "$INSTDIR\TCode.exe"
    !endif
    !ifdef BACKUP_DELETE_FAILURE
      CreateDirectory "$Z_UNUSED_OR_TCodeCleanupBackup"
    !endif
    !ifdef BACKUP_DELETE_FAILURE_REAL
      CreateDirectory "$TCodeCleanupBackup\hold"
      FileOpen $7 "$TCodeCleanupBackup\hold\locked.txt" w
      FileWrite $7 "keep backup"
    !endif
    ${If} $R0 != 0
      !insertmacro customOldUninstallRetryFailed
    ${EndIf}
    !insertmacro customUnInstallCheck
  !else
    !ifdef TRAILING_INSTDIR_SLASH
      Push $INSTDIR
      StrCpy $INSTDIR "$INSTDIR\"
      !insertmacro customRemoveFiles
      Pop $INSTDIR
    !else
      !insertmacro customRemoveFiles
    !endif
  !endif
  SetOutPath "$INSTDIR"
  File /oname=TCode.exe "${FIXTURE_EXE}"
  IfFileExists "$INSTDIR\owned-by-tcode.txt" 0 tcodeOwnedRemoved
    StrCpy $1 "present"
    Goto tcodeWriteMarker
  tcodeOwnedRemoved:
    StrCpy $1 "removed"
  tcodeWriteMarker:
  FileOpen $0 "$INSTDIR\remove-result.txt" w
  FileWrite $0 "$1"
  FileClose $0
SectionEnd
