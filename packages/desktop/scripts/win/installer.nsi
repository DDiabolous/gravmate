Unicode True
!include "MUI2.nsh"

!ifndef APP_VERSION
  !define APP_VERSION "1.2.0"
!endif
!ifndef STAGE_DIR
  !error "STAGE_DIR must be defined"
!endif
!ifndef OUT_FILE
  !error "OUT_FILE must be defined"
!endif
!ifndef ICON_FILE
  !error "ICON_FILE must be defined"
!endif

Name "GravMate ${APP_VERSION}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\GravMate"
InstallDirRegKey HKCU "Software\GravMate" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_ABORTWARNING
!define MUI_ICON "${ICON_FILE}"
!define MUI_UNICON "${ICON_FILE}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\GravMate.exe"
!define MUI_FINISHPAGE_RUN_TEXT "立即启动 GravMate"

!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CheckInstallDirectory
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"
LangString InstallFileConflict ${LANG_SIMPCHINESE} "此目录中已有与 GravMate 安装文件同名的文件。请选择其他目录。"
LangString InstallFileConflict ${LANG_ENGLISH} "The selected folder contains files that would be overwritten. Choose another folder."

!macro GravMatePayload operation
  !insertmacro ${operation} "" "GravMate.exe"
  !insertmacro ${operation} "" "GravMate-CLI.bat"
  !insertmacro ${operation} "" "README.txt"
  !insertmacro ${operation} "\runtime" "node.exe"
  !insertmacro ${operation} "\resources" "cli.mjs"
  !insertmacro ${operation} "\resources" "patch-helper.cjs"
  !insertmacro ${operation} "\resources\baseline" "manifest.json"
  !insertmacro ${operation} "\resources\baseline" "manifest.json.sig"
  !insertmacro ${operation} "\resources\baseline" "runtime.js"
  !insertmacro ${operation} "\resources\baseline" "shell-rules.json"
  !insertmacro ${operation} "\resources\baseline\main" "proxy.cjs"
  !insertmacro ${operation} "\resources\baseline\main" "account.cjs"
  !insertmacro ${operation} "\resources\baseline\main" "usage.cjs"
  !insertmacro ${operation} "\resources\baseline\main" "appearance.cjs"
  !insertmacro ${operation} "\resources\baseline\assets" "gemini-pet.json"
  !insertmacro ${operation} "\resources\baseline\assets" "gemini-theme.json"
  !insertmacro ${operation} "\resources\baseline\locales" "zh-CN.json"
  !insertmacro ${operation} "\resources\baseline\locales" "zh-TW.json"
  !insertmacro ${operation} "\resources\baseline\locales" "ja-JP.json"
  !insertmacro ${operation} "\resources\baseline\locales" "ko-KR.json"
  !insertmacro ${operation} "\resources\baseline\locales" "menu-labels.json"
  !insertmacro ${operation} "\resources\licenses" "Node.js.txt"
  !insertmacro ${operation} "\resources\licenses" "GravMate-LICENSE.txt"
  !insertmacro ${operation} "\resources\licenses" "GravMate-NOTICE.txt"
!macroend

!macro CheckPayloadFile directory filename
  IfFileExists "$INSTDIR${directory}\${filename}" conflict
!macroend

!macro InstallPayloadFile directory filename
  SetOutPath "$INSTDIR${directory}"
  File "${STAGE_DIR}${directory}\${filename}"
!macroend

!macro DeletePayloadFile directory filename
  Delete "$INSTDIR${directory}\${filename}"
!macroend

Function CheckInstallDirectory
  ReadRegStr $0 HKCU "Software\GravMate" "InstallDir"
  StrCmp "$INSTDIR" "$0" 0 check_files
  IfFileExists "$INSTDIR\Uninstall.exe" done
check_files:
  IfFileExists "$INSTDIR\Uninstall.exe" conflict
  !insertmacro GravMatePayload CheckPayloadFile
  Goto done
conflict:
  MessageBox MB_OK|MB_ICONEXCLAMATION "$(InstallFileConflict)" /SD IDOK
  Abort
done:
FunctionEnd

!macro StopGravMateProcesses
  ; 1. Stop GravMate.exe immediately
  nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /T /IM GravMate.exe'
  Pop $0
  Pop $1

  ; 2. Stop any bundled runtime\node.exe running inside $INSTDIR (without touching user's other Node processes)
  InitPluginsDir
  FileOpen $2 "$PLUGINSDIR\stop-gravmate.ps1" w
  FileWrite $2 "param([string]$$Dir)$\r$\n"
  FileWrite $2 "$$ProgressPreference = 'SilentlyContinue'$\r$\n"
  FileWrite $2 "$$target = [IO.Path]::GetFullPath($$Dir).TrimEnd('\') + '\'$\r$\n"
  FileWrite $2 "Get-CimInstance Win32_Process -Filter $\"Name='GravMate.exe' OR Name='node.exe'$\" -ErrorAction SilentlyContinue | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith($$target, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }$\r$\n"
  FileClose $2
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "$PLUGINSDIR\stop-gravmate.ps1" "$INSTDIR"'
  Pop $0
  Pop $1
  Sleep 600
!macroend

Function StopRunningGravMate
  !insertmacro StopGravMateProcesses
FunctionEnd

Function un.StopRunningGravMate
  !insertmacro StopGravMateProcesses
FunctionEnd

Section "GravMate" SecMain
  Call CheckInstallDirectory
  Call StopRunningGravMate
  !insertmacro GravMatePayload InstallPayloadFile
  SetOutPath "$INSTDIR"

  WriteRegStr HKCU "Software\GravMate" "InstallDir" "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ; Start Menu & Desktop shortcuts
  CreateDirectory "$SMPROGRAMS\GravMate"
  CreateShortcut "$SMPROGRAMS\GravMate\GravMate.lnk" "$INSTDIR\GravMate.exe" "" "$INSTDIR\GravMate.exe" 0
  CreateShortcut "$SMPROGRAMS\GravMate\卸载 GravMate.lnk" "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\GravMate.lnk" "$INSTDIR\GravMate.exe" "" "$INSTDIR\GravMate.exe" 0

  ; Add/Remove Programs registration
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\GravMate" "DisplayName" "GravMate"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\GravMate" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\GravMate" "Publisher" "GravMate"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\GravMate" "DisplayIcon" "$INSTDIR\GravMate.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\GravMate" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\GravMate" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\GravMate" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Call un.StopRunningGravMate
  SetOutPath "$TEMP"
  Delete "$DESKTOP\GravMate.lnk"
  Delete "$SMPROGRAMS\GravMate\GravMate.lnk"
  Delete "$SMPROGRAMS\GravMate\卸载 GravMate.lnk"
  RMDir "$SMPROGRAMS\GravMate"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\GravMate"
  DeleteRegKey HKCU "Software\GravMate"
  !insertmacro GravMatePayload DeletePayloadFile
  RMDir "$INSTDIR\resources\licenses"
  RMDir "$INSTDIR\resources\baseline\locales"
  RMDir "$INSTDIR\resources\baseline\main"
  RMDir "$INSTDIR\resources\baseline\assets"
  RMDir "$INSTDIR\resources\baseline"
  RMDir "$INSTDIR\resources"
  RMDir "$INSTDIR\runtime"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
