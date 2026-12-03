Unicode True
!include "MUI2.nsh"

!ifndef APP_VERSION
  !define APP_VERSION "0.1.0"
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
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

Section "GravMate" SecMain
  SetOutPath "$INSTDIR"
  File /r "${STAGE_DIR}\*.*"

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
  Delete "$DESKTOP\GravMate.lnk"
  RMDir /r "$SMPROGRAMS\GravMate"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\GravMate"
  DeleteRegKey HKCU "Software\GravMate"
  RMDir /r "$INSTDIR"
SectionEnd
