#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define WIN32_LEAN_AND_MEAN

#include <windows.h>
#include <commctrl.h>
#include <shlobj.h>
#include <shellapi.h>
#include <windowsx.h>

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
constexpr UINT SC_EXIT_GRAVMATE = 0x0010;

enum class ActionKind {
  RefreshStatus,
  Apply,
  Restart,
  Restore,
  ToggleAutostart,
  CheckUpdate,
};

struct HelperResult {
  ActionKind kind;
  std::string statusJson;
  std::string autoJson;
  std::string actionJson;
};

struct AppState {
  HWND hwnd = nullptr;
  HICON trayIcon = nullptr;
  UINT taskbarCreated = 0;
  HWND lblStatus = nullptr;
  HWND lblVersion = nullptr;
  HWND lblPath = nullptr;
  HWND lblAuto = nullptr;
  HWND lblTip = nullptr;
  HWND lblUpdate = nullptr;
  HWND btnApply = nullptr;
  HWND btnRestart = nullptr;
  HWND btnRestore = nullptr;
  HWND btnRefresh = nullptr;
  HWND btnAuto = nullptr;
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

  std::wstring rootDir;
  std::wstring nodeExe;
  std::wstring helperCjs;
  std::wstring cliMjs;
  std::wstring customAppPath;
  std::wstring updateUrl;

  bool busy = false;
  bool autostartInstalled = false;
  bool canRestore = false;
  bool appDetected = false;
  bool trayAdded = false;
  bool trayVersion4 = false;
  int dpi = 96;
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
  EnableWindow(g.btnAuto, !busy);
  EnableWindow(g.btnBrowse, !busy);
  EnableWindow(g.btnUpdate, !busy);
  EnableWindow(g.chkProxy, !busy);
  EnableMenuItem(GetSystemMenu(g.hwnd, FALSE), SC_EXIT_GRAVMATE, MF_BYCOMMAND | (busy ? MF_GRAYED : MF_ENABLED));
}

void DispatchAction(ActionKind kind) {
  if (g.busy) return;
  SetBusy(true);
  if (kind == ActionKind::CheckUpdate) {
    g.updateUrl.clear();
    SetWindowTextW(g.btnUpdate, L"检查更新");
    SetWindowTextW(g.lblUpdate, L"正在检查更新…");
  } else if (kind == ActionKind::Restart) {
    SetWindowTextW(g.lblTip, L"正在重启 Antigravity…");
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
  if (res.kind == ActionKind::Restart) {
    if (JsonGetBool(res.actionJson, "ok")) {
      SetWindowTextW(g.lblTip, JsonGetBool(res.actionJson, "restarted")
          ? L"已重启 Antigravity。" : L"已打开 Antigravity。");
    } else {
      const std::string error = JsonGetString(res.actionJson, "error");
      SetWindowTextW(g.lblTip, L"未能重启 Antigravity。");
      MessageBoxW(g.hwnd, error.empty() ? L"未收到 Antigravity 启动确认。" : Utf8ToWide(error).c_str(),
          L"重启失败", MB_OK | MB_ICONERROR | MB_SETFOREGROUND);
    }
    SetBusy(false);
    return;
  }
  if (res.kind == ActionKind::CheckUpdate) {
    const std::string error = JsonGetString(res.actionJson, "error");
    const std::string latest = JsonGetString(res.actionJson, "latestVersion");
    const std::string url = JsonGetString(res.actionJson, "releaseUrl");
    if (!error.empty()) {
      SetWindowTextW(g.lblUpdate, Utf8ToWide(error).c_str());
    } else if (latest.empty() || url.empty()) {
      SetWindowTextW(g.lblUpdate, L"检查更新失败，请稍后重试。");
    } else if (JsonGetBool(res.actionJson, "updateAvailable")) {
      g.updateUrl = Utf8ToWide(url);
      SetWindowTextW(g.lblUpdate, (L"发现新版本 " + Utf8ToWide(latest)).c_str());
      SetWindowTextW(g.btnUpdate, L"前往下载…");
    } else {
      SetWindowTextW(g.lblUpdate, L"没有可用更新。");
    }
    SetBusy(false);
    return;
  }
  if (res.kind == ActionKind::Apply) {
    std::string err = JsonGetString(res.actionJson, "error");
    if (!err.empty()) {
      MessageBoxW(g.hwnd, Utf8ToWide(err).c_str(), L"应用失败", MB_OK | MB_ICONERROR | MB_SETFOREGROUND);
    } else {
      MessageBoxW(g.hwnd, L"插件已应用。点击「重启 Antigravity」即可生效。", L"完成", MB_OK | MB_ICONINFORMATION | MB_SETFOREGROUND);
    }
  } else if (res.kind == ActionKind::Restore) {
    std::string err = JsonGetString(res.actionJson, "error");
    if (!err.empty()) {
      MessageBoxW(g.hwnd, Utf8ToWide(err).c_str(), L"还原失败", MB_OK | MB_ICONERROR | MB_SETFOREGROUND);
    } else {
      MessageBoxW(g.hwnd, L"已无损还原为原生 Antigravity。", L"完成", MB_OK | MB_ICONINFORMATION | MB_SETFOREGROUND);
    }
  } else if (res.kind == ActionKind::ToggleAutostart) {
    std::string err = JsonGetString(res.actionJson, "error");
    if (!err.empty()) {
      MessageBoxW(g.hwnd, Utf8ToWide(err).c_str(), L"自动恢复设置失败", MB_OK | MB_ICONERROR | MB_SETFOREGROUND);
    }
  }

  std::string statusErr = JsonGetString(res.statusJson, "error");
  g.appDetected = statusErr.empty() && !JsonGetString(res.statusJson, "appPath").empty();
  bool canRestore = false;
  if (!statusErr.empty()) {
    g.statusColor = RGB(220, 38, 38);
    SetWindowTextW(g.lblStatus, L"状态：未检测到 Antigravity");
    SetWindowTextW(g.lblVersion, L"说明：请点击下方「选择自定义安装目录…」");
    SetWindowTextW(g.lblPath, (L"详情：" + Utf8ToWide(statusErr)).c_str());
  } else {
    bool isPatched = JsonGetBool(res.statusJson, "isPatched");
    bool updated = JsonGetBool(res.statusJson, "appUpdatedSincePatch");
    bool hasBackup = JsonGetBool(res.statusJson, "hasBackup");
    std::string ver = JsonGetString(res.statusJson, "version");
    std::string appPath = JsonGetString(res.statusJson, "appPath");

    if (isPatched && updated) {
      g.statusColor = RGB(217, 119, 6);
      SetWindowTextW(g.lblStatus, L"状态：应用已更新，建议重新应用插件");
    } else if (isPatched) {
      g.statusColor = RGB(5, 150, 105);
      SetWindowTextW(g.lblStatus, L"状态：已应用插件 ✓");
    } else {
      g.statusColor = RGB(39, 39, 42);
      SetWindowTextW(g.lblStatus, L"状态：未应用插件");
    }
    SetWindowTextW(g.lblVersion, (L"版本：Antigravity " + Utf8ToWide(ver.empty() ? "-" : ver)).c_str());
    SetWindowTextW(g.lblPath, (L"目录：" + Utf8ToWide(appPath.empty() ? "-" : appPath)).c_str());
    canRestore = isPatched && hasBackup;
  }

  g.autostartInstalled = JsonGetBool(res.autoJson, "installed");
  if (g.autostartInstalled) {
    SetWindowTextW(g.lblAuto, L"后台自动恢复：已开启（开机自启）");
    SetWindowTextW(g.btnAuto, L"关闭更新后自动恢复");
  } else {
    SetWindowTextW(g.lblAuto, L"后台自动恢复：未开启");
    SetWindowTextW(g.btnAuto, L"开启更新后自动恢复");
  }

  SendMessageW(g.chkProxy, BM_SETCHECK, ReadProxyEnabled() ? BST_CHECKED : BST_UNCHECKED, 0);

  g.canRestore = canRestore;
  SetBusy(false);
  InvalidateRect(g.lblStatus, nullptr, TRUE);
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
  SendMessageW(g.chkProxy, BM_SETCHECK, ReadProxyEnabled() ? BST_CHECKED : BST_UNCHECKED, 0);
  if (!saved) {
    MessageBoxW(g.hwnd, L"无法保存网络代理设置。", L"代理设置失败", MB_OK | MB_ICONERROR | MB_SETFOREGROUND);
    return;
  }
  SetWindowTextW(g.lblTip, enabled
      ? L"已开启自动代理优化（跟随系统代理），重启 Antigravity 后生效。"
      : L"已关闭自动代理优化，重启 Antigravity 后生效。");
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
      if (g.updateUrl.empty()) {
        DispatchAction(ActionKind::CheckUpdate);
      } else if ((INT_PTR)ShellExecuteW(g.hwnd, L"open", g.updateUrl.c_str(), nullptr, nullptr, SW_SHOWNORMAL) <= 32) {
        SetWindowTextW(g.lblUpdate, L"无法打开发布页面。");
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
      SetProxyEnabled(fromTray ? !ReadProxyEnabled()
          : SendMessageW(g.chkProxy, BM_GETCHECK, 0, 0) == BST_CHECKED);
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
  AppendMenuW(menu, MF_STRING | available, IDM_CHECK_UPDATE, L"检查更新…");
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

void CreateFonts() {
  g.fontTitle = CreateFontW(-S(18), 0, 0, 0, FW_BOLD, FALSE, FALSE, FALSE,
                            DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                            DEFAULT_PITCH | FF_DONTCARE, L"Microsoft YaHei UI");
  g.fontBold = CreateFontW(-S(14), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE,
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

      CreateFonts();
      g.brushBg = CreateSolidBrush(RGB(248, 249, 252));
      g.brushCard = CreateSolidBrush(RGB(255, 255, 255));

      HWND title = CreateWindowExW(0, L"STATIC", L"GravMate",
          WS_CHILD | WS_VISIBLE, S(22), S(16), S(400), S(26), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(title, WM_SETFONT, (WPARAM)g.fontTitle, TRUE);

      HWND sub = CreateWindowExW(0, L"STATIC", L"多语言 · 主题 · 互动宠物 · 本地用量统计（免 Node.js 环境）",
          WS_CHILD | WS_VISIBLE, S(22), S(44), S(406), S(18), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(sub, WM_SETFONT, (WPARAM)g.fontSmall, TRUE);

      g.lblStatus = CreateWindowExW(0, L"STATIC", L"状态：正在检测 Antigravity 安装…",
          WS_CHILD | WS_VISIBLE | SS_ENDELLIPSIS, S(36), S(84), S(374), S(22), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblStatus, WM_SETFONT, (WPARAM)g.fontBold, TRUE);

      g.lblVersion = CreateWindowExW(0, L"STATIC", L"版本：-",
          WS_CHILD | WS_VISIBLE | SS_ENDELLIPSIS, S(36), S(112), S(374), S(18), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblVersion, WM_SETFONT, (WPARAM)g.fontBody, TRUE);

      g.lblPath = CreateWindowExW(0, L"STATIC", L"目录：-",
          WS_CHILD | WS_VISIBLE | SS_ENDELLIPSIS, S(36), S(134), S(374), S(18), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblPath, WM_SETFONT, (WPARAM)g.fontSmall, TRUE);

      g.lblAuto = CreateWindowExW(0, L"STATIC", L"后台自动恢复：检测中…",
          WS_CHILD | WS_VISIBLE | SS_ENDELLIPSIS, S(36), S(158), S(374), S(18), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblAuto, WM_SETFONT, (WPARAM)g.fontSmall, TRUE);

      g.btnApply = CreateWindowExW(0, L"BUTTON", L"应用插件",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_DEFPUSHBUTTON,
          S(22), S(204), S(94), S(36), hwnd, (HMENU)(INT_PTR)IDC_BTN_APPLY, nullptr, nullptr);
      SendMessageW(g.btnApply, WM_SETFONT, (WPARAM)g.fontBody, TRUE);

      g.btnRestart = CreateWindowExW(0, L"BUTTON", L"重启 Antigravity",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_PUSHBUTTON,
          S(124), S(204), S(114), S(36), hwnd, (HMENU)(INT_PTR)IDC_BTN_RESTART, nullptr, nullptr);
      SendMessageW(g.btnRestart, WM_SETFONT, (WPARAM)g.fontBody, TRUE);

      g.btnRestore = CreateWindowExW(0, L"BUTTON", L"还原原生",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_PUSHBUTTON,
          S(246), S(204), S(90), S(36), hwnd, (HMENU)(INT_PTR)IDC_BTN_RESTORE, nullptr, nullptr);
      SendMessageW(g.btnRestore, WM_SETFONT, (WPARAM)g.fontBody, TRUE);

      g.btnRefresh = CreateWindowExW(0, L"BUTTON", L"刷新状态",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_PUSHBUTTON,
          S(344), S(204), S(82), S(36), hwnd, (HMENU)(INT_PTR)IDC_BTN_REFRESH, nullptr, nullptr);
      SendMessageW(g.btnRefresh, WM_SETFONT, (WPARAM)g.fontBody, TRUE);

      g.btnAuto = CreateWindowExW(0, L"BUTTON", L"开启更新后自动恢复",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_PUSHBUTTON,
          S(22), S(250), S(198), S(32), hwnd, (HMENU)(INT_PTR)IDC_BTN_AUTO, nullptr, nullptr);
      SendMessageW(g.btnAuto, WM_SETFONT, (WPARAM)g.fontBody, TRUE);

      g.btnBrowse = CreateWindowExW(0, L"BUTTON", L"选择自定义安装目录…",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_PUSHBUTTON,
          S(228), S(250), S(198), S(32), hwnd, (HMENU)(INT_PTR)IDC_BTN_BROWSE, nullptr, nullptr);
      SendMessageW(g.btnBrowse, WM_SETFONT, (WPARAM)g.fontBody, TRUE);

      g.chkProxy = CreateWindowExW(0, L"BUTTON", L"自动代理优化（免 TUN，跟随系统代理）",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_AUTOCHECKBOX,
          S(24), S(292), S(390), S(22), hwnd, (HMENU)(INT_PTR)IDC_CHK_PROXY, nullptr, nullptr);
      SendMessageW(g.chkProxy, WM_SETFONT, (WPARAM)g.fontBody, TRUE);

      g.lblTip = CreateWindowExW(0, L"STATIC", L"提示：应用、还原或切换代理后请重启 Antigravity。",
          WS_CHILD | WS_VISIBLE, S(22), S(322), S(406), S(18), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblTip, WM_SETFONT, (WPARAM)g.fontSmall, TRUE);

      HWND managerVersion = CreateWindowExW(0, L"STATIC", kManagerVersionLabel,
          WS_CHILD | WS_VISIBLE, S(22), S(353), S(246), S(18), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(managerVersion, WM_SETFONT, (WPARAM)g.fontBody, TRUE);

      g.lblUpdate = CreateWindowExW(0, L"STATIC", L"",
          WS_CHILD | WS_VISIBLE, S(22), S(374), S(262), S(28), hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblUpdate, WM_SETFONT, (WPARAM)g.fontSmall, TRUE);

      g.btnUpdate = CreateWindowExW(0, L"BUTTON", L"检查更新",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_PUSHBUTTON,
          S(298), S(353), S(128), S(32), hwnd, (HMENU)(INT_PTR)IDC_BTN_UPDATE, nullptr, nullptr);
      SendMessageW(g.btnUpdate, WM_SETFONT, (WPARAM)g.fontBody, TRUE);

      ChangeWindowMessageFilterEx(hwnd, WM_TRAY, MSGFLT_ALLOW, nullptr);
      if (g.taskbarCreated) ChangeWindowMessageFilterEx(hwnd, g.taskbarCreated, MSGFLT_ALLOW, nullptr);
      HMENU systemMenu = GetSystemMenu(hwnd, FALSE);
      AppendMenuW(systemMenu, MF_SEPARATOR, 0, nullptr);
      AppendMenuW(systemMenu, MF_STRING, SC_EXIT_GRAVMATE, L"退出管理器");
      AddTrayIcon();
      DispatchAction(ActionKind::RefreshStatus);
      return 0;
    }

    case WM_PAINT: {
      PAINTSTRUCT ps{};
      HDC hdc = BeginPaint(hwnd, &ps);
      RECT rc{};
      GetClientRect(hwnd, &rc);
      FillRect(hdc, &rc, g.brushBg);

      RECT card{S(22), S(72), S(426), S(190)};
      HPEN pen = CreatePen(PS_SOLID, 1, RGB(228, 228, 231));
      HGDIOBJ oldPen = SelectObject(hdc, pen);
      HGDIOBJ oldBrush = SelectObject(hdc, g.brushCard);
      RoundRect(hdc, card.left, card.top, card.right, card.bottom, S(10), S(10));
      SelectObject(hdc, oldBrush);
      SelectObject(hdc, oldPen);
      DeleteObject(pen);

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
      if (ctrl == g.lblVersion || ctrl == g.lblPath || ctrl == g.lblAuto) {
        SetTextColor(hdc, ctrl == g.lblVersion ? RGB(63, 63, 70) : RGB(113, 113, 122));
        return reinterpret_cast<INT_PTR>(g.brushCard);
      }
      if (ctrl == g.lblTip) {
        SetTextColor(hdc, RGB(113, 113, 122));
        return reinterpret_cast<INT_PTR>(g.brushBg);
      }
      SetTextColor(hdc, RGB(39, 39, 42));
      return reinterpret_cast<INT_PTR>(g.brushBg);
    }

    case WM_CTLCOLORBTN: {
      HDC hdc = reinterpret_cast<HDC>(wParam);
      HWND ctrl = reinterpret_cast<HWND>(lParam);
      if (ctrl == g.chkProxy) {
        SetBkMode(hdc, TRANSPARENT);
        SetTextColor(hdc, RGB(39, 39, 42));
        return reinterpret_cast<INT_PTR>(g.brushBg);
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
  RECT wr{0, 0, MulDiv(448, dpi, 96), MulDiv(412, dpi, 96)};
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

  CoUninitialize();
  return static_cast<int>(msg.wParam);
}
