#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define WIN32_LEAN_AND_MEAN

#include <windows.h>
#include <objidl.h>
#include <gdiplus.h>
#include <dwmapi.h>
#include <commctrl.h>
#include <shlobj.h>
#include <shellapi.h>
#include <windowsx.h>

#include <algorithm>
#include <string>
#include <vector>
#include <thread>
#include <fstream>
#include <sstream>

#ifndef GRAVMATE_VERSION
#define GRAVMATE_VERSION L"未知"
#endif

namespace {

constexpr wchar_t kManagerVersionLabel[] = L"GravMate " GRAVMATE_VERSION;
constexpr int IDI_APPICON = 101;
constexpr UINT WM_HELPER_DONE = WM_APP + 1;
constexpr UINT WM_TRAY = WM_APP + 2;
constexpr UINT WM_SHOW_PANEL = WM_APP + 3;
constexpr UINT TRAY_ICON_ID = 1;

constexpr int IDC_BTN_APPLY = 1001;
constexpr int IDC_BTN_RESTORE = 1002;
constexpr int IDC_BTN_REFRESH = 1003;
constexpr int IDC_BTN_AUTO = 1004;
constexpr int IDC_BTN_BROWSE = 1005;
constexpr int IDC_CHK_PROXY = 1006;
constexpr int IDC_BTN_UPDATE = 1007;
constexpr int IDC_BTN_RESTART = 1008;
constexpr int IDM_OPEN_PANEL = 1101;
constexpr int IDM_EXIT = 1102;
constexpr int IDM_CHECK_UPDATE = 1103;
constexpr int IDM_PATCH_UPDATE = 1111;
constexpr int IDM_PATCH_ROLLBACK = 1112;
constexpr UINT SC_EXIT_GRAVMATE = 0x0010;
constexpr int kHeroTextLeft = 78;
constexpr int kHeroTextRight = 372;
constexpr int kHeroTitleTop = 26;
constexpr int kFooterVersionLeft = 18;
constexpr int kFooterTextTop = 323;
constexpr int kUpdateButtonLeft = 284;

enum class ActionKind {
  RefreshStatus,
  Apply,
  Restart,
  Restore,
  ToggleAutostart,
  CheckUpdate,
  PatchUpdate,
  PatchRollback,
};

struct HelperResult {
  ActionKind kind;
  std::string statusJson;
  std::string autoJson;
  std::string actionJson;
};

struct AppState {
  HWND hwnd = nullptr;
  HICON appIcon = nullptr;
  HICON trayIcon = nullptr;
  UINT taskbarCreated = 0;
  HWND lblStatus = nullptr;
  HWND lblPatchVersion = nullptr;
  HWND lblVersion = nullptr;
  HWND lblPath = nullptr;
  HWND lblManagerVersion = nullptr;
  HWND lblUpdate = nullptr;
  HWND btnApply = nullptr;
  HWND btnRestart = nullptr;
  HWND btnRestore = nullptr;
  HWND btnRefresh = nullptr;
  HWND chkAuto = nullptr;
  HWND btnBrowse = nullptr;
  HWND btnUpdate = nullptr;
  HWND chkProxy = nullptr;

  HFONT fontTitle = nullptr;
  HFONT fontBold = nullptr;
  HFONT fontBody = nullptr;
  HFONT fontSmall = nullptr;
  HBRUSH brushBg = nullptr;
  HBRUSH brushCard = nullptr;
  COLORREF statusColor = RGB(39, 39, 42);
  COLORREF versionColor = RGB(92, 92, 98);

  std::wstring rootDir;
  std::wstring nodeExe;
  std::wstring helperCjs;
  std::wstring cliMjs;
  std::wstring customAppPath;
  std::wstring updateStatusText;

  bool busy = false;
  bool autostartInstalled = false;
  bool proxyEnabled = true;
  bool canRestore = false;
  bool appDetected = false;
  bool trayAdded = false;
  bool trayVersion4 = false;
  int dpi = 96;
  HWND hoveredCtrl = nullptr;
};

AppState g;

int S(int px) {
  return MulDiv(px, g.dpi, 96);
}

std::wstring Utf8ToWide(const std::string& utf8) {
  if (utf8.empty()) return L"";
  int len = MultiByteToWideChar(CP_UTF8, 0, utf8.data(), (int)utf8.size(), nullptr, 0);
  if (len <= 0) return L"";
  std::wstring out(len, L'\0');
  MultiByteToWideChar(CP_UTF8, 0, utf8.data(), (int)utf8.size(), out.data(), len);
  return out;
}

std::wstring QuoteArg(const std::wstring& arg) {
  std::wstring out = L"\"";
  for (wchar_t ch : arg) {
    if (ch == L'"') out += L"\\\"";
    else out += ch;
  }
  out += L"\"";
  return out;
}

std::string RunNodeHelper(const std::wstring& op, const std::wstring& appPath = L"", const std::wstring& extra = L"") {
  std::wstring cmd = QuoteArg(g.nodeExe) + L" " + QuoteArg(g.helperCjs) + L" " + QuoteArg(op);
  if (!appPath.empty()) {
    cmd += L" " + QuoteArg(appPath);
  } else if (!extra.empty()) {
    cmd += L" \"\"";
  }
  if (!extra.empty()) {
    cmd += L" " + QuoteArg(extra);
  }

  SECURITY_ATTRIBUTES sa{};
  sa.nLength = sizeof(sa);
  sa.bInheritHandle = TRUE;

  HANDLE hRead = nullptr, hWrite = nullptr;
  if (!CreatePipe(&hRead, &hWrite, &sa, 0)) {
    return "{\"error\":\"无法创建子进程通信管道\"}";
  }
  SetHandleInformation(hRead, HANDLE_FLAG_INHERIT, 0);

  STARTUPINFOW si{};
  si.cb = sizeof(si);
  si.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
  si.wShowWindow = SW_HIDE;
  si.hStdOutput = hWrite;
  si.hStdError = hWrite;

  PROCESS_INFORMATION pi{};
  std::vector<wchar_t> cmdBuf(cmd.begin(), cmd.end());
  cmdBuf.push_back(L'\0');

  BOOL ok = CreateProcessW(
      nullptr,
      cmdBuf.data(),
      nullptr,
      nullptr,
      TRUE,
      CREATE_NO_WINDOW,
      nullptr,
      g.rootDir.c_str(),
      &si,
      &pi);

  CloseHandle(hWrite);

  if (!ok) {
    CloseHandle(hRead);
    return "{\"error\":\"无法启动内置 Node.js 运行时，请确认已完整解压压缩包。\"}";
  }

  std::string output;
  char buffer[4096];
  DWORD bytesRead = 0;
  while (ReadFile(hRead, buffer, sizeof(buffer), &bytesRead, nullptr) && bytesRead > 0) {
    output.append(buffer, bytesRead);
  }
  CloseHandle(hRead);
  WaitForSingleObject(pi.hProcess, 60000);
  CloseHandle(pi.hThread);
  CloseHandle(pi.hProcess);

  size_t firstBrace = output.find('{');
  size_t lastBrace = output.rfind('}');
  if (firstBrace != std::string::npos && lastBrace != std::string::npos && lastBrace >= firstBrace) {
    return output.substr(firstBrace, lastBrace - firstBrace + 1);
  }
  return output;
}

bool JsonGetBool(const std::string& json, const std::string& key, bool fallback = false) {
  std::string needle = "\"" + key + "\"";
  size_t pos = json.find(needle);
  if (pos == std::string::npos) return fallback;
  pos = json.find(':', pos + needle.size());
  if (pos == std::string::npos) return fallback;
  pos++;
  while (pos < json.size() && (json[pos] == ' ' || json[pos] == '\t' || json[pos] == '\r' || json[pos] == '\n')) pos++;
  if (json.compare(pos, 4, "true") == 0) return true;
  if (json.compare(pos, 5, "false") == 0) return false;
  return fallback;
}

std::string JsonGetString(const std::string& json, const std::string& key) {
  std::string needle = "\"" + key + "\"";
  size_t pos = json.find(needle);
  if (pos == std::string::npos) return "";
  pos = json.find(':', pos + needle.size());
  if (pos == std::string::npos) return "";
  pos++;
  while (pos < json.size() && (json[pos] == ' ' || json[pos] == '\t' || json[pos] == '\r' || json[pos] == '\n')) pos++;
  if (pos >= json.size() || json[pos] != '"') return "";
  pos++;
  std::string out;
  while (pos < json.size()) {
    char c = json[pos++];
    if (c == '"') break;
    if (c == '\\' && pos < json.size()) {
      char esc = json[pos++];
      switch (esc) {
        case '"': out.push_back('"'); break;
        case '\\': out.push_back('\\'); break;
        case '/': out.push_back('/'); break;
        case 'n': out.push_back('\n'); break;
        case 'r': out.push_back('\r'); break;
        case 't': out.push_back('\t'); break;
        case 'u':
          if (pos + 4 <= json.size()) {
            unsigned int cp = 0;
            std::istringstream iss(json.substr(pos, 4));
            iss >> std::hex >> cp;
            pos += 4;
            if (cp < 0x80) {
              out.push_back((char)cp);
            } else if (cp < 0x800) {
              out.push_back((char)(0xC0 | (cp >> 6)));
              out.push_back((char)(0x80 | (cp & 0x3F)));
            } else {
              out.push_back((char)(0xE0 | (cp >> 12)));
              out.push_back((char)(0x80 | ((cp >> 6) & 0x3F)));
              out.push_back((char)(0x80 | (cp & 0x3F)));
            }
          }
          break;
        default: out.push_back(esc); break;
      }
    } else {
      out.push_back(c);
    }
  }
  return out;
}

std::wstring GetHaHomeDir() {
  wchar_t envBuf[MAX_PATH * 2]{};
  if (GetEnvironmentVariableW(L"GRAVMATE_HOME_DIR", envBuf, (DWORD)std::size(envBuf)) > 0) {
    return envBuf;
  }
  if (GetEnvironmentVariableW(L"USERPROFILE", envBuf, (DWORD)std::size(envBuf)) > 0) {
    return std::wstring(envBuf) + L"\\.gravmate";
  }
  return g.rootDir;
}

std::wstring GetProxyConfigPath() {
  return GetHaHomeDir() + L"\\network-proxy.json";
}

bool ReadProxyEnabled() {
  std::wstring p = GetProxyConfigPath();
  HANDLE h = CreateFileW(p.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return true;
  std::string content;
  char buf[1024];
  DWORD read = 0;
  while (ReadFile(h, buf, sizeof(buf), &read, nullptr) && read > 0) {
    content.append(buf, read);
  }
  CloseHandle(h);
  std::string mode = JsonGetString(content, "mode");
  if (mode.empty()) return true;
  return mode != "off";
}

bool WriteProxyEnabled(bool enabled) {
  std::wstring dir = GetHaHomeDir();
  SHCreateDirectoryExW(nullptr, dir.c_str(), nullptr);
  std::wstring p = GetProxyConfigPath();
  std::string json = enabled
      ? "{\n  \"mode\": \"system\",\n  \"customUrl\": \"\"\n}\n"
      : "{\n  \"mode\": \"off\",\n  \"customUrl\": \"\"\n}\n";
  HANDLE h = CreateFileW(p.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return false;
  DWORD written = 0;
  bool saved = WriteFile(h, json.data(), (DWORD)json.size(), &written, nullptr) && written == json.size();
  CloseHandle(h);
  return saved;
}

void SetBusy(bool busy) {
  g.busy = busy;
  EnableWindow(g.btnApply, !busy);
  EnableWindow(g.btnRestart, !busy && g.appDetected);
  EnableWindow(g.btnRestore, !busy && g.canRestore);
  EnableWindow(g.btnRefresh, !busy);
  EnableWindow(g.chkAuto, !busy);
  EnableWindow(g.btnBrowse, !busy);
  EnableWindow(g.btnUpdate, !busy);
  EnableWindow(g.chkProxy, !busy);
  EnableMenuItem(GetSystemMenu(g.hwnd, FALSE), SC_EXIT_GRAVMATE, MF_BYCOMMAND | (busy ? MF_GRAYED : MF_ENABLED));
}

int MeasureLabel(HFONT font, const wchar_t* text) {
  HDC hdc = GetDC(g.hwnd);
  if (!hdc) return 0;
  HGDIOBJ previous = SelectObject(hdc, font);
  RECT rect{};
  DrawTextW(hdc, text, -1, &rect, DT_CALCRECT | DT_SINGLELINE | DT_NOPREFIX);
  SelectObject(hdc, previous);
  ReleaseDC(g.hwnd, hdc);
  return rect.right;
}

void SetUpdateStatusText(const wchar_t* text) {
  g.updateStatusText = text;
  SetWindowTextW(g.lblUpdate, text);
  ShowWindow(g.lblUpdate, g.updateStatusText.empty() ? SW_HIDE : SW_SHOW);
}

void SetPatchVersionText(const std::wstring& text) {
  const int left = S(kHeroTextLeft);
  const int right = S(kHeroTextRight);
  if (text.empty()) {
    ShowWindow(g.lblPatchVersion, SW_HIDE);
    MoveWindow(g.lblStatus, left, S(kHeroTitleTop), right - left, S(22), TRUE);
    return;
  }

  wchar_t status[64]{};
  GetWindowTextW(g.lblStatus, status, ARRAYSIZE(status));
  const int statusWidth = MeasureLabel(g.fontTitle, status) + S(3);
  const int badgeLeft = left + statusWidth + S(4);
  const int badgeWidth = (std::min)(MeasureLabel(g.fontBold, text.c_str()) + S(16), right - badgeLeft);
  MoveWindow(g.lblStatus, left, S(kHeroTitleTop), statusWidth, S(22), TRUE);
  SetWindowTextW(g.lblPatchVersion, text.c_str());
  MoveWindow(g.lblPatchVersion, badgeLeft, S(kHeroTitleTop + 1), badgeWidth, S(18), TRUE);
  ShowWindow(g.lblPatchVersion, SW_SHOW);
  InvalidateRect(g.lblPatchVersion, nullptr, FALSE);
}

void DispatchAction(ActionKind kind) {
  if (g.busy) return;
  SetBusy(true);
  if (kind == ActionKind::CheckUpdate) {
    SetUpdateStatusText(L"正在检查客户端更新…");
  } else if (kind == ActionKind::PatchUpdate || kind == ActionKind::PatchRollback) {
    SetUpdateStatusText(kind == ActionKind::PatchUpdate ? L"正在检查补丁…" : L"正在回滚补丁…");
  } else if (kind == ActionKind::Restart) {
    SetWindowTextW(g.btnRestart, L"正在重启…");
  }
  bool currentlyAuto = g.autostartInstalled;
  std::wstring appPath = g.customAppPath;
  std::wstring cliMjs = g.cliMjs;

  std::thread([kind, currentlyAuto, appPath, cliMjs]() {
    auto* res = new HelperResult{};
    res->kind = kind;
    if (kind == ActionKind::CheckUpdate) {
      res->actionJson = RunNodeHelper(L"check-update");
      if (!PostMessageW(g.hwnd, WM_HELPER_DONE, 0, reinterpret_cast<LPARAM>(res))) delete res;
      return;
    }
    if (kind == ActionKind::PatchUpdate || kind == ActionKind::PatchRollback) {
      res->actionJson = RunNodeHelper(kind == ActionKind::PatchUpdate ? L"patch-update" : L"patch-rollback", appPath);
      if (!PostMessageW(g.hwnd, WM_HELPER_DONE, 0, reinterpret_cast<LPARAM>(res))) delete res;
      return;
    }
    if (kind == ActionKind::Restart) {
      res->actionJson = RunNodeHelper(L"restart", appPath);
      if (!PostMessageW(g.hwnd, WM_HELPER_DONE, 0, reinterpret_cast<LPARAM>(res))) delete res;
      return;
    }
    if (kind == ActionKind::Apply) {
      res->actionJson = RunNodeHelper(L"apply", appPath);
    } else if (kind == ActionKind::Restore) {
      res->actionJson = RunNodeHelper(L"restore", appPath);
    } else if (kind == ActionKind::ToggleAutostart) {
      if (currentlyAuto) {
        res->actionJson = RunNodeHelper(L"autostart-uninstall");
      } else {
        res->actionJson = RunNodeHelper(L"autostart-install", appPath, cliMjs);
      }
    }
    res->statusJson = RunNodeHelper(L"status", appPath);
    res->autoJson = RunNodeHelper(L"autostart-status");
    PostMessageW(g.hwnd, WM_HELPER_DONE, 0, reinterpret_cast<LPARAM>(res));
  }).detach();
}

void ApplyStatusToUI(const HelperResult& res) {
  const std::string actionError = JsonGetString(res.actionJson, "error");
  if (!actionError.empty()) {
    OutputDebugStringW((L"GravMate: " + Utf8ToWide(actionError) + L"\n").c_str());
  }
  if (res.kind == ActionKind::Restart) {
    if (actionError.empty() && !JsonGetBool(res.actionJson, "ok")) {
      OutputDebugStringW(L"GravMate: Antigravity launch was not confirmed.\n");
    }
    SetWindowTextW(g.btnRestart, L"重启 Antigravity");
    SetBusy(false);
    return;
  }
  if (res.kind == ActionKind::PatchUpdate || res.kind == ActionKind::PatchRollback) {
    const std::string text = actionError.empty() ? JsonGetString(res.actionJson, "message") : actionError;
    SetUpdateStatusText(text.empty() ? L"补丁操作失败。" : Utf8ToWide(text).c_str());
    SetBusy(false);
    return;
  }
  if (res.kind == ActionKind::CheckUpdate) {
    const std::string latest = JsonGetString(res.actionJson, "latestVersion");
    const std::string url = JsonGetString(res.actionJson, "releaseUrl");
    if (!actionError.empty() || latest.empty() || url.empty()) {
      SetUpdateStatusText(L"检查更新失败，请稍后重试。");
    } else if (JsonGetBool(res.actionJson, "updateAvailable")) {
      const auto message = L"发现客户端版本 " + Utf8ToWide(latest) + L"。前往下载？";
      SetUpdateStatusText(message.c_str());
      if (MessageBoxW(g.hwnd, message.c_str(), L"GravMate 客户端", MB_YESNO | MB_ICONINFORMATION) == IDYES) {
        ShellExecuteW(g.hwnd, L"open", Utf8ToWide(url).c_str(), nullptr, nullptr, SW_SHOWNORMAL);
      }
    } else {
      SetUpdateStatusText(L"没有可用更新。");
    }
    SetBusy(false);
    return;
  }
  std::string statusErr = JsonGetString(res.statusJson, "error");
  if (!statusErr.empty()) {
    OutputDebugStringW((L"GravMate: " + Utf8ToWide(statusErr) + L"\n").c_str());
  }
  std::string appPath = JsonGetString(res.statusJson, "appPath");
  g.appDetected = statusErr.empty() && !appPath.empty();
  bool canRestore = false;
  std::wstring patchVersionText;
  if (!g.appDetected) {
    g.statusColor = RGB(220, 38, 38);
    g.versionColor = RGB(92, 92, 98);
    SetWindowTextW(g.lblStatus, L"未检测到 Antigravity");
    SetWindowTextW(g.lblVersion, L"请点击下方「选择目录…」定位安装路径");
    SetWindowTextW(g.lblPath, L"");
  } else {
    bool isPatched = JsonGetBool(res.statusJson, "isPatched");
    bool updated = JsonGetBool(res.statusJson, "appUpdatedSincePatch");
    bool hasBackup = JsonGetBool(res.statusJson, "hasBackup");
    std::string ver = JsonGetString(res.statusJson, "version");
    std::string appliedPatch = JsonGetString(res.statusJson, "appliedPatchVersion");
    const std::string pendingPayload = JsonGetString(res.statusJson, "pendingPayloadVersion");
    const std::wstring wPending = Utf8ToWide(pendingPayload);
    if (updated) {
      g.statusColor = RGB(217, 119, 6);
      SetWindowTextW(g.lblStatus, L"更新后需要重新应用");
    } else if (isPatched) {
      if (!appliedPatch.empty()) {
        std::wstring wApplied = Utf8ToWide(appliedPatch);
        if (!wPending.empty() && wApplied != wPending) {
          g.statusColor = RGB(217, 119, 6);
          SetWindowTextW(g.lblStatus, L"待重启");
          patchVersionText = wApplied + L" → " + wPending;
        } else {
          g.statusColor = RGB(5, 150, 105);
          SetWindowTextW(g.lblStatus, L"已应用");
          patchVersionText = wApplied;
        }
      } else {
        g.statusColor = RGB(5, 150, 105);
        SetWindowTextW(g.lblStatus, L"已应用插件");
      }
    } else {
      g.statusColor = RGB(39, 39, 42);
      SetWindowTextW(g.lblStatus, L"尚未应用插件");
    }
    g.versionColor = RGB(92, 92, 98);
    SetWindowTextW(g.lblVersion, (L"Antigravity " + Utf8ToWide(ver.empty() ? "-" : ver)).c_str());
    SetWindowTextW(g.lblPath, Utf8ToWide(appPath).c_str());
    canRestore = isPatched && hasBackup;
  }

  SetPatchVersionText(patchVersionText);
  g.autostartInstalled = JsonGetBool(res.autoJson, "installed");
  g.proxyEnabled = ReadProxyEnabled();
  InvalidateRect(g.chkAuto, nullptr, FALSE);
  InvalidateRect(g.chkProxy, nullptr, FALSE);

  g.canRestore = canRestore;
  SetBusy(false);
  InvalidateRect(g.lblStatus, nullptr, TRUE);
  InvalidateRect(g.lblVersion, nullptr, TRUE);
}

void BrowseCustomFolder() {
  BROWSEINFOW bi{};
  bi.hwndOwner = g.hwnd;
  bi.lpszTitle = L"请选择 Antigravity 安装目录（包含 resources\\app.asar 的目录）";
  bi.ulFlags = BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE;
  PIDLIST_ABSOLUTE pidl = SHBrowseForFolderW(&bi);
  if (pidl) {
    wchar_t pathBuf[MAX_PATH]{};
    if (SHGetPathFromIDListW(pidl, pathBuf)) {
      g.customAppPath = pathBuf;
      DispatchAction(ActionKind::RefreshStatus);
    }
    CoTaskMemFree(pidl);
  }
}

NOTIFYICONDATAW TrayIconData() {
  NOTIFYICONDATAW icon{};
  icon.cbSize = sizeof(icon);
  icon.hWnd = g.hwnd;
  icon.uID = TRAY_ICON_ID;
  return icon;
}

bool AddTrayIcon() {
  auto icon = TrayIconData();
  icon.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP | NIF_SHOWTIP;
  icon.uCallbackMessage = WM_TRAY;
  icon.hIcon = g.trayIcon;
  lstrcpynW(icon.szTip, L"GravMate", static_cast<int>(std::size(icon.szTip)));
  g.trayAdded = Shell_NotifyIconW(NIM_ADD, &icon) || Shell_NotifyIconW(NIM_MODIFY, &icon);
  icon.uVersion = NOTIFYICON_VERSION_4;
  g.trayVersion4 = g.trayAdded && Shell_NotifyIconW(NIM_SETVERSION, &icon);
  return g.trayAdded;
}

void ShowPanel() {
  ShowWindow(g.hwnd, IsIconic(g.hwnd) ? SW_RESTORE : SW_SHOW);
  SetForegroundWindow(GetLastActivePopup(g.hwnd));
}

void SetProxyEnabled(bool enabled) {
  bool saved = WriteProxyEnabled(enabled);
  g.proxyEnabled = ReadProxyEnabled();
  InvalidateRect(g.chkProxy, nullptr, FALSE);
  if (!saved) {
    OutputDebugStringW(L"GravMate: Could not save proxy settings.\n");
  }
}

void HandleCommand(int id, bool fromTray = false) {
  if (id == IDM_OPEN_PANEL) {
    ShowPanel();
    return;
  }
  if (g.busy || !IsWindowEnabled(g.hwnd)) return;

  switch (id) {
    case IDC_BTN_APPLY:
      DispatchAction(ActionKind::Apply);
      break;
    case IDC_BTN_RESTART:
      if (g.appDetected) DispatchAction(ActionKind::Restart);
      break;
    case IDC_BTN_RESTORE:
      if (g.canRestore && MessageBoxW(g.hwnd,
              L"确定要将 Antigravity 还原为原版吗？\n请先完全退出 Antigravity。", L"确认还原",
              MB_YESNO | MB_ICONQUESTION | MB_SETFOREGROUND) == IDYES) {
        DispatchAction(ActionKind::Restore);
      }
      break;
    case IDC_BTN_REFRESH:
      DispatchAction(ActionKind::RefreshStatus);
      break;
    case IDC_BTN_UPDATE:
    case IDM_PATCH_UPDATE:
      if (fromTray) ShowPanel();
      DispatchAction(ActionKind::PatchUpdate);
      break;
    case IDM_PATCH_ROLLBACK:
      if (MessageBoxW(g.hwnd, L"回滚补丁将在重启 Antigravity 后生效。", L"确认回滚",
              MB_YESNO | MB_ICONQUESTION | MB_SETFOREGROUND) == IDYES) {
        DispatchAction(ActionKind::PatchRollback);
      }
      break;
    case IDM_CHECK_UPDATE:
      ShowPanel();
      DispatchAction(ActionKind::CheckUpdate);
      break;
    case IDC_BTN_AUTO:
      DispatchAction(ActionKind::ToggleAutostart);
      break;
    case IDC_BTN_BROWSE:
      BrowseCustomFolder();
      break;
    case IDC_CHK_PROXY:
      SetProxyEnabled(!ReadProxyEnabled());
      break;
    case IDM_EXIT:
      DestroyWindow(g.hwnd);
      break;
  }
}

void ShowTrayMenu(POINT point) {
  if (!IsWindowEnabled(g.hwnd)) return;
  HMENU menu = CreatePopupMenu();
  if (!menu) return;

  UINT available = g.busy ? MF_GRAYED : MF_ENABLED;
  AppendMenuW(menu, MF_STRING, IDM_OPEN_PANEL, L"打开面板");
  SetMenuDefaultItem(menu, IDM_OPEN_PANEL, FALSE);
  AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
  AppendMenuW(menu, MF_STRING | available, IDC_BTN_APPLY, L"应用插件");
  AppendMenuW(menu, MF_STRING | (g.appDetected ? available : MF_GRAYED), IDC_BTN_RESTART, L"重启 Antigravity");
  AppendMenuW(menu, MF_STRING | available, IDC_BTN_REFRESH, L"刷新状态");
  AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
  AppendMenuW(menu, MF_STRING | available | (g.autostartInstalled ? MF_CHECKED : MF_UNCHECKED),
              IDC_BTN_AUTO, L"更新后自动恢复补丁");
  AppendMenuW(menu, MF_STRING | available | (ReadProxyEnabled() ? MF_CHECKED : MF_UNCHECKED),
              IDC_CHK_PROXY, L"自动代理优化（免 TUN）");
  AppendMenuW(menu, MF_STRING | (g.canRestore ? available : MF_GRAYED), IDC_BTN_RESTORE, L"还原原版…");
  AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
  AppendMenuW(menu, MF_STRING | MF_GRAYED, 0, kManagerVersionLabel);
  AppendMenuW(menu, MF_STRING | available, IDM_PATCH_UPDATE, L"更新补丁…");
  AppendMenuW(menu, MF_STRING | available, IDM_PATCH_ROLLBACK, L"回滚补丁…");
  AppendMenuW(menu, MF_STRING | available, IDM_CHECK_UPDATE, L"检查客户端更新…");
  AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
  AppendMenuW(menu, MF_STRING | available, IDM_EXIT, L"退出管理器");

  SetForegroundWindow(g.hwnd);
  UINT command = TrackPopupMenu(menu, TPM_RIGHTBUTTON | TPM_RETURNCMD | TPM_NONOTIFY,
                                point.x, point.y, 0, g.hwnd, nullptr);
  PostMessageW(g.hwnd, WM_NULL, 0, 0);
  DestroyMenu(menu);
  if (command) {
    HandleCommand(command, true);
  } else {
    auto icon = TrayIconData();
    Shell_NotifyIconW(NIM_SETFOCUS, &icon);
  }
}

void AddRoundRectPath(Gdiplus::GraphicsPath& path, float x, float y, float w, float h, float r) {
  float d = r * 2.0f;
  if (d > w) d = w;
  if (d > h) d = h;
  path.AddArc(x, y, d, d, 180.0f, 90.0f);
  path.AddArc(x + w - d, y, d, d, 270.0f, 90.0f);
  path.AddArc(x + w - d, y + h - d, d, d, 0.0f, 90.0f);
  path.AddArc(x, y + h - d, d, d, 90.0f, 90.0f);
  path.CloseFigure();
}

void DrawPatchVersionPill(const DRAWITEMSTRUCT& item) {
  FillRect(item.hDC, &item.rcItem, g.brushCard);
  {
    Gdiplus::Graphics gfx(item.hDC);
    gfx.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
    Gdiplus::GraphicsPath path;
    const float width = static_cast<float>(item.rcItem.right - item.rcItem.left) - 1.0f;
    const float height = static_cast<float>(item.rcItem.bottom - item.rcItem.top) - 1.0f;
    AddRoundRectPath(path, item.rcItem.left + 0.5f, item.rcItem.top + 0.5f, width, height, height / 2);
    Gdiplus::SolidBrush brush(Gdiplus::Color(255, 229, 229, 234));
    gfx.FillPath(&brush, &path);
  }

  const int length = GetWindowTextLengthW(item.hwndItem);
  std::wstring text(length + 1, L'\0');
  GetWindowTextW(item.hwndItem, text.data(), length + 1);
  RECT textRect = item.rcItem;
  InflateRect(&textRect, -S(8), 0);
  const int saved = SaveDC(item.hDC);
  SelectObject(item.hDC, g.fontBold);
  SetBkMode(item.hDC, TRANSPARENT);
  SetTextColor(item.hDC, RGB(39, 39, 42));
  DrawTextW(item.hDC, text.c_str(), -1, &textRect,
            DT_SINGLELINE | DT_CENTER | DT_VCENTER | DT_END_ELLIPSIS | DT_NOPREFIX);
  RestoreDC(item.hDC, saved);
}

LRESULT CALLBACK FluentControlSubclassProc(
    HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam, UINT_PTR, DWORD_PTR) {
  switch (msg) {
    case WM_MOUSEMOVE:
      if (g.hoveredCtrl != hwnd) {
        HWND prev = g.hoveredCtrl;
        g.hoveredCtrl = hwnd;
        if (prev && IsWindow(prev)) InvalidateRect(prev, nullptr, FALSE);
        TRACKMOUSEEVENT tme{sizeof(tme), TME_LEAVE, hwnd, 0};
        TrackMouseEvent(&tme);
        InvalidateRect(hwnd, nullptr, FALSE);
      }
      break;
    case WM_MOUSELEAVE:
      if (g.hoveredCtrl == hwnd) {
        g.hoveredCtrl = nullptr;
        InvalidateRect(hwnd, nullptr, FALSE);
      }
      break;
    case WM_SETCURSOR:
      if (IsWindowEnabled(hwnd)) {
        SetCursor(LoadCursorW(nullptr, IDC_HAND));
        return TRUE;
      }
      break;
    case WM_ERASEBKGND:
      return 1;
  }
  return DefSubclassProc(hwnd, msg, wParam, lParam);
}

void AttachFluentHover(HWND ctrl) {
  if (ctrl) SetWindowSubclass(ctrl, FluentControlSubclassProc, 1, 0);
}

void DrawFluentButton(const DRAWITEMSTRUCT* dis, bool isPrimary, bool isSmall) {
  HDC hdc = dis->hDC;
  RECT rc = dis->rcItem;
  int w = rc.right - rc.left;
  int h = rc.bottom - rc.top;
  if (w <= 0 || h <= 0) return;

  bool disabled = (dis->itemState & ODS_DISABLED) != 0;
  bool pressed = (dis->itemState & ODS_SELECTED) != 0;
  bool hovered = !disabled && (g.hoveredCtrl == dis->hwndItem);

  HDC memDc = CreateCompatibleDC(hdc);
  HBITMAP bmp = CreateCompatibleBitmap(hdc, w, h);
  HGDIOBJ oldBmp = SelectObject(memDc, bmp);

  // Fill parent background behind rounded corners
  bool insideCard = (dis->hwndItem == g.btnApply || dis->hwndItem == g.btnRestart);
  RECT localRc{0, 0, w, h};
  FillRect(memDc, &localRc, insideCard ? g.brushCard : g.brushBg);

  {
    Gdiplus::Graphics gfx(memDc);
    gfx.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
    gfx.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);

    Gdiplus::GraphicsPath path;
    float radius = static_cast<float>(S(5));
    AddRoundRectPath(path, 0.5f, 0.5f, static_cast<float>(w) - 1.5f, static_cast<float>(h) - 1.5f, radius);

    Gdiplus::Color fillCol, borderCol;
    if (isPrimary) {
      if (disabled) {
        fillCol = Gdiplus::Color(255, 224, 224, 224);
        borderCol = Gdiplus::Color(255, 214, 214, 214);
      } else if (pressed) {
        fillCol = Gdiplus::Color(255, 0, 78, 152);
        borderCol = Gdiplus::Color(255, 0, 68, 134);
      } else if (hovered) {
        fillCol = Gdiplus::Color(255, 25, 110, 192);
        borderCol = Gdiplus::Color(255, 0, 86, 168);
      } else {
        fillCol = Gdiplus::Color(255, 0, 95, 184);
        borderCol = Gdiplus::Color(255, 0, 78, 152);
      }
    } else {
      if (disabled) {
        fillCol = Gdiplus::Color(255, 247, 247, 247);
        borderCol = Gdiplus::Color(255, 232, 232, 232);
      } else if (pressed) {
        fillCol = Gdiplus::Color(255, 238, 238, 238);
        borderCol = Gdiplus::Color(255, 212, 212, 212);
      } else if (hovered) {
        fillCol = Gdiplus::Color(255, 245, 245, 245);
        borderCol = Gdiplus::Color(255, 214, 214, 214);
      } else {
        fillCol = Gdiplus::Color(255, 253, 253, 253);
        borderCol = Gdiplus::Color(255, 222, 222, 222);
      }
    }

    Gdiplus::SolidBrush fillBrush(fillCol);
    Gdiplus::Pen borderPen(borderCol, 1.0f);
    gfx.FillPath(&fillBrush, &path);
    gfx.DrawPath(&borderPen, &path);

    // Subtle Win11 bottom bevel highlight for secondary buttons
    if (!isPrimary && !disabled && !pressed) {
      Gdiplus::Pen bottomPen(Gdiplus::Color(255, 200, 200, 200), 1.0f);
      gfx.DrawLine(&bottomPen, radius, static_cast<float>(h) - 1.0f,
                   static_cast<float>(w) - radius, static_cast<float>(h) - 1.0f);
    }
  }

  wchar_t text[128]{};
  GetWindowTextW(dis->hwndItem, text, 128);
  SetBkMode(memDc, TRANSPARENT);
  HFONT font = isSmall ? g.fontSmall : g.fontBody;
  HGDIOBJ oldFont = SelectObject(memDc, font);
  if (isPrimary) {
    SetTextColor(memDc, disabled ? RGB(145, 145, 145) : RGB(255, 255, 255));
  } else {
    SetTextColor(memDc, disabled ? RGB(160, 160, 160) : RGB(27, 27, 27));
  }
  DrawTextW(memDc, text, -1, &localRc, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
  SelectObject(memDc, oldFont);

  BitBlt(hdc, rc.left, rc.top, w, h, memDc, 0, 0, SRCCOPY);
  SelectObject(memDc, oldBmp);
  DeleteObject(bmp);
  DeleteDC(memDc);
}

void DrawFluentToggleRow(const DRAWITEMSTRUCT* dis, bool isOn) {
  HDC hdc = dis->hDC;
  RECT rc = dis->rcItem;
  int w = rc.right - rc.left;
  int h = rc.bottom - rc.top;
  if (w <= 0 || h <= 0) return;

  bool disabled = (dis->itemState & ODS_DISABLED) != 0;
  bool pressed = (dis->itemState & ODS_SELECTED) != 0;
  bool hovered = !disabled && (g.hoveredCtrl == dis->hwndItem);

  HDC memDc = CreateCompatibleDC(hdc);
  HBITMAP bmp = CreateCompatibleBitmap(hdc, w, h);
  HGDIOBJ oldBmp = SelectObject(memDc, bmp);

  RECT localRc{0, 0, w, h};
  HBRUSH rowBg = CreateSolidBrush(
      pressed ? RGB(240, 240, 242) : (hovered ? RGB(245, 245, 247) : RGB(251, 251, 251)));
  FillRect(memDc, &localRc, rowBg);
  DeleteObject(rowBg);

  // Left label text
  wchar_t text[128]{};
  GetWindowTextW(dis->hwndItem, text, 128);
  SetBkMode(memDc, TRANSPARENT);
  HGDIOBJ oldFont = SelectObject(memDc, g.fontBody);
  SetTextColor(memDc, disabled ? RGB(155, 155, 155) : RGB(27, 27, 27));
  RECT textRc{S(14), 0, w - S(82), h};
  DrawTextW(memDc, text, -1, &textRc, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);

  // Win11 "开" / "关" state text next to toggle (matches Windows 11 Settings)
  SetTextColor(memDc, disabled ? RGB(165, 165, 165) : (isOn ? RGB(27, 27, 27) : RGB(96, 96, 96)));
  RECT stateRc{w - S(80), 0, w - S(60), h};
  DrawTextW(memDc, isOn ? L"开" : L"关", -1, &stateRc, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
  SelectObject(memDc, oldFont);

  // Win11 Fluent Toggle Switch capsule (40x20 logical px)
  {
    Gdiplus::Graphics gfx(memDc);
    gfx.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
    gfx.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);

    float tw = static_cast<float>(S(40));
    float th = static_cast<float>(S(20));
    float tx = static_cast<float>(w - S(14)) - tw;
    float ty = (static_cast<float>(h) - th) * 0.5f;
    float tr = th * 0.5f;

    Gdiplus::GraphicsPath trackPath;
    AddRoundRectPath(trackPath, tx, ty, tw, th, tr);

    if (isOn) {
      Gdiplus::Color trackCol = disabled
          ? Gdiplus::Color(255, 198, 198, 198)
          : (hovered ? Gdiplus::Color(255, 25, 110, 192) : Gdiplus::Color(255, 0, 95, 184));
      Gdiplus::SolidBrush trackBrush(trackCol);
      gfx.FillPath(&trackBrush, &trackPath);

      float knob = static_cast<float>(S(12));
      float kx = tx + tw - knob - static_cast<float>(S(4));
      float ky = ty + (th - knob) * 0.5f;
      Gdiplus::SolidBrush knobBrush(Gdiplus::Color(255, 255, 255, 255));
      gfx.FillEllipse(&knobBrush, kx, ky, knob, knob);
    } else {
      Gdiplus::Color trackFill = hovered
          ? Gdiplus::Color(255, 238, 238, 238) : Gdiplus::Color(255, 245, 245, 245);
      Gdiplus::Color strokeCol = disabled
          ? Gdiplus::Color(255, 196, 196, 196) : Gdiplus::Color(255, 134, 134, 134);
      Gdiplus::SolidBrush trackBrush(trackFill);
      Gdiplus::Pen trackPen(strokeCol, 1.2f);
      gfx.FillPath(&trackBrush, &trackPath);
      gfx.DrawPath(&trackPen, &trackPath);

      float knob = static_cast<float>(S(12));
      float kx = tx + static_cast<float>(S(4));
      float ky = ty + (th - knob) * 0.5f;
      Gdiplus::SolidBrush knobBrush(disabled
          ? Gdiplus::Color(255, 175, 175, 175) : Gdiplus::Color(255, 92, 92, 92));
      gfx.FillEllipse(&knobBrush, kx, ky, knob, knob);
    }
  }

  BitBlt(hdc, rc.left, rc.top, w, h, memDc, 0, 0, SRCCOPY);
  SelectObject(memDc, oldBmp);
  DeleteObject(bmp);
  DeleteDC(memDc);
}

void ApplyWin11WindowStyle(HWND hwnd) {
  constexpr DWORD kDwmwaWindowCornerPreference = 33;
  constexpr DWORD kDwmwaCaptionColor = 35;
  constexpr DWORD kDwmwaTextColor = 36;
  constexpr DWORD kDwmwcpRound = 2;
  DWORD corner = kDwmwcpRound;
  COLORREF captionBg = RGB(243, 243, 243);
  COLORREF captionText = RGB(27, 27, 27);
  DwmSetWindowAttribute(hwnd, kDwmwaWindowCornerPreference, &corner, sizeof(corner));
  DwmSetWindowAttribute(hwnd, kDwmwaCaptionColor, &captionBg, sizeof(captionBg));
  DwmSetWindowAttribute(hwnd, kDwmwaTextColor, &captionText, sizeof(captionText));
}

void CreateFonts() {
  g.fontTitle = CreateFontW(-S(16), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE,
                            DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                            DEFAULT_PITCH | FF_DONTCARE, L"Microsoft YaHei UI");
  g.fontBold = CreateFontW(-S(12), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE,
                           DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                           DEFAULT_PITCH | FF_DONTCARE, L"Microsoft YaHei UI");
  g.fontBody = CreateFontW(-S(13), 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE,
                           DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                           DEFAULT_PITCH | FF_DONTCARE, L"Microsoft YaHei UI");
  g.fontSmall = CreateFontW(-S(11), 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE,
                            DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                            DEFAULT_PITCH | FF_DONTCARE, L"Microsoft YaHei UI");
}

LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
  if (g.taskbarCreated && msg == g.taskbarCreated) {
    if (!AddTrayIcon() && !IsWindowVisible(hwnd)) ShowWindow(hwnd, SW_SHOWMINNOACTIVE);
    return 0;
  }

  switch (msg) {
    case WM_CREATE: {
      g.hwnd = hwnd;
      HDC hdc = GetDC(hwnd);
      g.dpi = hdc ? GetDeviceCaps(hdc, LOGPIXELSY) : 96;
      if (hdc) ReleaseDC(hwnd, hdc);

      ApplyWin11WindowStyle(hwnd);
      CreateFonts();
      g.brushBg = CreateSolidBrush(RGB(243, 243, 243));
      g.brushCard = CreateSolidBrush(RGB(251, 251, 251));
      g.proxyEnabled = ReadProxyEnabled();

      // Section 1: Hero Card (Icon + Status + Version + Path + Equal Dual Primary Buttons)
      g.lblStatus = CreateWindowExW(0, L"STATIC", L"正在检测安装…",
          WS_CHILD | WS_VISIBLE | SS_ENDELLIPSIS, S(kHeroTextLeft), S(kHeroTitleTop),
          S(kHeroTextRight) - S(kHeroTextLeft), S(22), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblStatus, WM_SETFONT, (WPARAM)g.fontTitle, TRUE);

      g.lblPatchVersion = CreateWindowExW(0, L"STATIC", L"", WS_CHILD | SS_OWNERDRAW,
          0, 0, 0, 0, hwnd, nullptr, nullptr, nullptr);

      g.lblVersion = CreateWindowExW(0, L"STATIC", L"Antigravity",
          WS_CHILD | WS_VISIBLE | SS_ENDELLIPSIS, S(78), S(50), S(294), S(17), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblVersion, WM_SETFONT, (WPARAM)g.fontSmall, TRUE);

      g.lblPath = CreateWindowExW(0, L"STATIC", L"",
          WS_CHILD | WS_VISIBLE | SS_ENDELLIPSIS, S(32), S(75), S(340), S(16), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblPath, WM_SETFONT, (WPARAM)g.fontSmall, TRUE);

      g.btnApply = CreateWindowExW(0, L"BUTTON", L"应用插件",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW,
          S(32), S(101), S(166), S(35), hwnd, (HMENU)(INT_PTR)IDC_BTN_APPLY, nullptr, nullptr);
      AttachFluentHover(g.btnApply);

      g.btnRestart = CreateWindowExW(0, L"BUTTON", L"重启 Antigravity",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW,
          S(206), S(101), S(166), S(35), hwnd, (HMENU)(INT_PTR)IDC_BTN_RESTART, nullptr, nullptr);
      AttachFluentHover(g.btnRestart);

      // Section 2: Win11 Fluent Grouped Toggle Card
      g.chkAuto = CreateWindowExW(0, L"BUTTON", L"更新后自动恢复补丁（开机自启）",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW,
          S(18), S(166), S(368), S(43), hwnd, (HMENU)(INT_PTR)IDC_BTN_AUTO, nullptr, nullptr);
      AttachFluentHover(g.chkAuto);

      g.chkProxy = CreateWindowExW(0, L"BUTTON", L"自动代理优化（免 TUN，跟随系统代理）",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW,
          S(18), S(211), S(368), S(43), hwnd, (HMENU)(INT_PTR)IDC_CHK_PROXY, nullptr, nullptr);
      AttachFluentHover(g.chkProxy);

      // Section 3: Compact Secondary Utility Row
      g.btnRestore = CreateWindowExW(0, L"BUTTON", L"还原原版",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW,
          S(16), S(268), S(118), S(28), hwnd, (HMENU)(INT_PTR)IDC_BTN_RESTORE, nullptr, nullptr);
      AttachFluentHover(g.btnRestore);

      g.btnRefresh = CreateWindowExW(0, L"BUTTON", L"刷新状态",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW,
          S(143), S(268), S(118), S(28), hwnd, (HMENU)(INT_PTR)IDC_BTN_REFRESH, nullptr, nullptr);
      AttachFluentHover(g.btnRefresh);

      g.btnBrowse = CreateWindowExW(0, L"BUTTON", L"选择目录…",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW,
          S(270), S(268), S(118), S(28), hwnd, (HMENU)(INT_PTR)IDC_BTN_BROWSE, nullptr, nullptr);
      AttachFluentHover(g.btnBrowse);

      // Section 4: Footer Version & Update Row
      const int footerVersionWidth = MeasureLabel(g.fontBold, kManagerVersionLabel) + S(3);
      const int updateStatusLeft = S(kFooterVersionLeft) + footerVersionWidth + S(6);
      g.lblManagerVersion = CreateWindowExW(0, L"STATIC", kManagerVersionLabel,
          WS_CHILD | WS_VISIBLE, S(kFooterVersionLeft), S(kFooterTextTop),
          footerVersionWidth, S(16), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblManagerVersion, WM_SETFONT, (WPARAM)g.fontBold, TRUE);

      g.lblUpdate = CreateWindowExW(0, L"STATIC", L"",
          WS_CHILD | SS_NOTIFY | SS_ENDELLIPSIS, updateStatusLeft, S(kFooterTextTop),
          S(kUpdateButtonLeft - 10) - updateStatusLeft, S(16), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblUpdate, WM_SETFONT, (WPARAM)g.fontSmall, TRUE);

      HWND updateTip = CreateWindowExW(0, TOOLTIPS_CLASSW, nullptr, WS_POPUP | TTS_NOPREFIX,
          CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, hwnd, nullptr, nullptr, nullptr);
      if (updateTip) {
        TOOLINFOW tool{};
        tool.cbSize = sizeof(tool);
        tool.uFlags = TTF_IDISHWND | TTF_SUBCLASS;
        tool.hwnd = hwnd;
        tool.uId = reinterpret_cast<UINT_PTR>(g.lblUpdate);
        tool.lpszText = LPSTR_TEXTCALLBACKW;
        SendMessageW(updateTip, TTM_ADDTOOLW, 0, reinterpret_cast<LPARAM>(&tool));
      }

      g.btnUpdate = CreateWindowExW(0, L"BUTTON", L"更新补丁",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW,
          S(kUpdateButtonLeft), S(317), S(104), S(28), hwnd, (HMENU)(INT_PTR)IDC_BTN_UPDATE, nullptr, nullptr);
      AttachFluentHover(g.btnUpdate);

      ChangeWindowMessageFilterEx(hwnd, WM_TRAY, MSGFLT_ALLOW, nullptr);
      if (g.taskbarCreated) ChangeWindowMessageFilterEx(hwnd, g.taskbarCreated, MSGFLT_ALLOW, nullptr);
      HMENU systemMenu = GetSystemMenu(hwnd, FALSE);
      AppendMenuW(systemMenu, MF_SEPARATOR, 0, nullptr);
      AppendMenuW(systemMenu, MF_STRING, SC_EXIT_GRAVMATE, L"退出管理器");
      AddTrayIcon();
      DispatchAction(ActionKind::RefreshStatus);
      return 0;
    }

    case WM_DRAWITEM: {
      const auto* dis = reinterpret_cast<const DRAWITEMSTRUCT*>(lParam);
      if (!dis) break;
      if (dis->hwndItem == g.lblPatchVersion) {
        DrawPatchVersionPill(*dis);
        return TRUE;
      }
      if (dis->CtlType != ODT_BUTTON) break;
      if (dis->hwndItem == g.chkAuto) {
        DrawFluentToggleRow(dis, g.autostartInstalled);
        return TRUE;
      }
      if (dis->hwndItem == g.chkProxy) {
        DrawFluentToggleRow(dis, g.proxyEnabled);
        return TRUE;
      }
      bool isPrimary = (dis->hwndItem == g.btnApply);
      bool isSmall = (dis->hwndItem == g.btnRestore || dis->hwndItem == g.btnRefresh ||
                      dis->hwndItem == g.btnBrowse || dis->hwndItem == g.btnUpdate);
      DrawFluentButton(dis, isPrimary, isSmall);
      return TRUE;
    }

    case WM_PAINT: {
      PAINTSTRUCT ps{};
      HDC hdc = BeginPaint(hwnd, &ps);
      RECT rc{};
      GetClientRect(hwnd, &rc);
      FillRect(hdc, &rc, g.brushBg);

      {
        Gdiplus::Graphics gfx(hdc);
        gfx.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
        gfx.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);

        Gdiplus::SolidBrush cardBrush(Gdiplus::Color(255, 251, 251, 251));
        Gdiplus::Pen cardPen(Gdiplus::Color(255, 229, 229, 229), 1.0f);
        float cardR = static_cast<float>(S(8));

        // Hero Card
        Gdiplus::GraphicsPath heroPath;
        AddRoundRectPath(heroPath, static_cast<float>(S(16)), static_cast<float>(S(12)),
                         static_cast<float>(S(372)), static_cast<float>(S(140)), cardR);
        gfx.FillPath(&cardBrush, &heroPath);
        gfx.DrawPath(&cardPen, &heroPath);

        // Preferences Card
        Gdiplus::GraphicsPath prefPath;
        AddRoundRectPath(prefPath, static_cast<float>(S(16)), static_cast<float>(S(164)),
                         static_cast<float>(S(372)), static_cast<float>(S(92)), cardR);
        gfx.FillPath(&cardBrush, &prefPath);
        gfx.DrawPath(&cardPen, &prefPath);

        // Hairline dividers
        Gdiplus::Pen sepPen(Gdiplus::Color(255, 236, 236, 236), 1.0f);
        gfx.DrawLine(&sepPen, static_cast<float>(S(32)), static_cast<float>(S(210)),
                     static_cast<float>(S(372)), static_cast<float>(S(210)));
        gfx.DrawLine(&sepPen, static_cast<float>(S(16)), static_cast<float>(S(306)),
                     static_cast<float>(S(388)), static_cast<float>(S(306)));
      }

      if (g.appIcon) {
        DrawIconEx(hdc, S(32), S(27), g.appIcon, S(36), S(36), 0, nullptr, DI_NORMAL);
      }

      EndPaint(hwnd, &ps);
      return 0;
    }

    case WM_CTLCOLORSTATIC: {
      HDC hdc = reinterpret_cast<HDC>(wParam);
      HWND ctrl = reinterpret_cast<HWND>(lParam);
      SetBkMode(hdc, TRANSPARENT);
      if (ctrl == g.lblStatus) {
        SetTextColor(hdc, g.statusColor);
        return reinterpret_cast<INT_PTR>(g.brushCard);
      }
      if (ctrl == g.lblVersion || ctrl == g.lblPath) {
        SetTextColor(hdc, ctrl == g.lblVersion ? g.versionColor : RGB(142, 142, 152));
        return reinterpret_cast<INT_PTR>(g.brushCard);
      }
      if (ctrl == g.lblUpdate) {
        SetTextColor(hdc, RGB(113, 113, 122));
        return reinterpret_cast<INT_PTR>(g.brushBg);
      }
      SetTextColor(hdc, RGB(27, 27, 27));
      return reinterpret_cast<INT_PTR>(g.brushBg);
    }

    case WM_NOTIFY: {
      auto* notification = reinterpret_cast<NMHDR*>(lParam);
      if (notification->code == TTN_GETDISPINFOW &&
          notification->idFrom == reinterpret_cast<UINT_PTR>(g.lblUpdate)) {
        auto* tip = reinterpret_cast<NMTTDISPINFOW*>(lParam);
        tip->lpszText = g.updateStatusText.data();
        return 0;
      }
      break;
    }

    case WM_COMMAND:
      if (lParam && HIWORD(wParam) == BN_CLICKED) HandleCommand(LOWORD(wParam));
      return 0;

    case WM_SYSCOMMAND:
      if ((wParam & 0xfff0) != SC_EXIT_GRAVMATE) break;
      HandleCommand(IDM_EXIT);
      return 0;

    case WM_CLOSE:
      ShowWindow(hwnd, (g.trayAdded || AddTrayIcon()) ? SW_HIDE : SW_MINIMIZE);
      return 0;

    case WM_SHOW_PANEL:
      ShowPanel();
      return 0;

    case WM_TRAY: {
      UINT iconId = g.trayVersion4 ? HIWORD(lParam) : static_cast<UINT>(wParam);
      if (iconId != TRAY_ICON_ID) return 0;
      UINT event = LOWORD(lParam);
      if (event == NIN_SELECT || event == NIN_KEYSELECT || (!g.trayVersion4 && event == WM_LBUTTONUP)) {
        ShowPanel();
      } else if (event == WM_CONTEXTMENU || (!g.trayVersion4 && event == WM_RBUTTONUP)) {
        POINT point{GET_X_LPARAM(wParam), GET_Y_LPARAM(wParam)};
        if (!g.trayVersion4 || (point.x == -1 && point.y == -1)) GetCursorPos(&point);
        ShowTrayMenu(point);
      }
      return 0;
    }

    case WM_HELPER_DONE: {
      auto* res = reinterpret_cast<HelperResult*>(lParam);
      if (res) {
        ApplyStatusToUI(*res);
        delete res;
      }
      return 0;
    }

    case WM_DESTROY: {
      if (g.trayAdded) {
        auto icon = TrayIconData();
        Shell_NotifyIconW(NIM_DELETE, &icon);
      }
      if (g.fontTitle) DeleteObject(g.fontTitle);
      if (g.fontBold) DeleteObject(g.fontBold);
      if (g.fontBody) DeleteObject(g.fontBody);
      if (g.fontSmall) DeleteObject(g.fontSmall);
      if (g.brushBg) DeleteObject(g.brushBg);
      if (g.brushCard) DeleteObject(g.brushCard);
      PostQuitMessage(0);
      return 0;
    }
  }
  return DefWindowProcW(hwnd, msg, wParam, lParam);
}

}  // namespace

int WINAPI wWinMain(HINSTANCE hInstance, HINSTANCE, PWSTR, int nCmdShow) {
  TOKEN_ELEVATION elevation{};
  HANDLE token = nullptr;
  if (OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) {
    DWORD size = 0;
    GetTokenInformation(token, TokenElevation, &elevation, sizeof(elevation), &size);
    CloseHandle(token);
  }
  // Keep the elevated launch available for installs under Program Files.
  const wchar_t* windowClass = elevation.TokenIsElevated
      ? L"GravMateDesktopWindowElevated" : L"GravMateDesktopWindow";
  if (HWND existing = FindWindowW(windowClass, nullptr)) {
    DWORD processId = 0;
    GetWindowThreadProcessId(existing, &processId);
    AllowSetForegroundWindow(processId);
    if (PostMessageW(existing, WM_SHOW_PANEL, 0, 0)) return 0;
  }

  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

  ULONG_PTR gdiplusToken = 0;
  Gdiplus::GdiplusStartupInput gdiplusInput;
  Gdiplus::GdiplusStartup(&gdiplusToken, &gdiplusInput, nullptr);

  INITCOMMONCONTROLSEX icc{sizeof(icc), ICC_STANDARD_CLASSES | ICC_WIN95_CLASSES};
  InitCommonControlsEx(&icc);

  wchar_t exePath[MAX_PATH]{};
  GetModuleFileNameW(nullptr, exePath, MAX_PATH);
  std::wstring full(exePath);
  size_t slash = full.find_last_of(L"\\/");
  g.rootDir = (slash != std::wstring::npos) ? full.substr(0, slash) : L".";
  g.nodeExe = g.rootDir + L"\\runtime\\node.exe";
  g.helperCjs = g.rootDir + L"\\resources\\patch-helper.cjs";
  g.cliMjs = g.rootDir + L"\\resources\\cli.mjs";

  WNDCLASSEXW wc{};
  wc.cbSize = sizeof(wc);
  wc.lpfnWndProc = WndProc;
  wc.hInstance = hInstance;
  wc.hIcon = LoadIconW(hInstance, MAKEINTRESOURCEW(IDI_APPICON));
  g.appIcon = wc.hIcon;
  g.trayIcon = static_cast<HICON>(LoadImageW(hInstance, MAKEINTRESOURCEW(IDI_APPICON), IMAGE_ICON,
      GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_SHARED));
  if (!g.trayIcon) g.trayIcon = wc.hIcon;
  wc.hIconSm = g.trayIcon;
  wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  wc.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_WINDOW + 1);
  wc.lpszClassName = windowClass;
  RegisterClassExW(&wc);
  g.taskbarCreated = RegisterWindowMessageW(L"TaskbarCreated");

  HDC screenDc = GetDC(nullptr);
  int dpi = screenDc ? GetDeviceCaps(screenDc, LOGPIXELSY) : 96;
  if (screenDc) ReleaseDC(nullptr, screenDc);

  DWORD style = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX;
  RECT wr{0, 0, MulDiv(404, dpi, 96), MulDiv(362, dpi, 96)};
  AdjustWindowRectEx(&wr, style, FALSE, 0);
  int w = wr.right - wr.left;
  int h = wr.bottom - wr.top;
  int x = (GetSystemMetrics(SM_CXSCREEN) - w) / 2;
  int y = (GetSystemMetrics(SM_CYSCREEN) - h) / 2;

  HWND hwnd = CreateWindowExW(
      0, wc.lpszClassName, L"GravMate", style,
      x, y, w, h, nullptr, nullptr, hInstance, nullptr);
  if (!hwnd) {
    CoUninitialize();
    return 1;
  }

  ShowWindow(hwnd, nCmdShow);
  UpdateWindow(hwnd);

  MSG msg{};
  while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
    if (!IsDialogMessageW(hwnd, &msg)) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
  }

  if (gdiplusToken) Gdiplus::GdiplusShutdown(gdiplusToken);
  CoUninitialize();
  return static_cast<int>(msg.wParam);
}
