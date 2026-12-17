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
#include <tlhelp32.h>
#include <windowsx.h>

#include <algorithm>
#include <fstream>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#ifndef GRAVMATE_VERSION
#define GRAVMATE_VERSION L"未知"
#endif

namespace {

constexpr wchar_t kManagerVersionLabel[] = L"GravMate " GRAVMATE_VERSION;
constexpr wchar_t kReleasesFallbackUrl[] = L"https://github.com/DDiabolous/gravmate/releases";
constexpr int IDI_APPICON = 101;

constexpr UINT WM_HELPER_DONE = WM_APP + 1;
constexpr UINT WM_TRAY = WM_APP + 2;
constexpr UINT WM_SHOW_PANEL = WM_APP + 3;
constexpr UINT WM_PATCH_PROGRESS = WM_APP + 4;
constexpr UINT TRAY_ICON_ID = 1;

constexpr UINT_PTR TIMER_POLL_RUNNING = 1;
constexpr UINT_PTR TIMER_CLEAR_PATCH_LOG = 2;
constexpr UINT_PTR TIMER_CLEAR_CLIENT_STATUS = 3;
constexpr UINT_PTR TIMER_AUTO_CLIENT_UPDATE = 4;

constexpr int IDC_BTN_CTA = 1001;
constexpr int IDC_BTN_RESTART = 1002;
constexpr int IDC_BTN_PATCH_UPDATE = 1003;
constexpr int IDC_BTN_ROLLBACK = 1004;
constexpr int IDC_BTN_UNINSTALL = 1005;
constexpr int IDC_CHK_AUTO = 1006;
constexpr int IDC_BTN_CLIENT_UPDATE = 1008;

constexpr int IDM_OPEN_PANEL = 1101;
constexpr int IDM_EXIT = 1102;
constexpr int IDM_INSTALL_PATCH = 1103;
constexpr int IDM_OPEN_CLIENT_UPDATE = 1104;
constexpr UINT SC_EXIT_GRAVMATE = 0x0010;

constexpr int kClientWidth = 380;
constexpr int kCardLeft = 16;
constexpr int kCardWidth = 348;
constexpr int kRowHeight = 42;
constexpr int kHeroHeaderHeight = 68;
constexpr int kHeroCtaHeight = 52;
constexpr int kFooterHeight = 46;

enum class ActionKind {
  RefreshStatus,
  SilentRefresh,
  Apply,
  Restart,
  Restore,
  ToggleAutostart,
  CheckClientUpdate,
  SilentCheckClientUpdate,
  PatchUpdate,
  PatchRollback,
};

enum class HeroBadgeKind {
  None,
  Healthy,
  PendingRestart,
  Warning,
  Inactive,
  NotFound,
  Working,
};

enum class CtaMode {
  Hidden,
  Install,
  Reinstall,
  RestartToApply,
  BrowseApp,
};

enum class Tone {
  Info,
  Success,
  Warning,
  Error,
};

struct HelperResult {
  ActionKind kind;
  std::string statusJson;
  std::string autoJson;
  std::string actionJson;
};

struct LayoutMetrics {
  int heroTop = 12;
  int heroHeight = kHeroHeaderHeight;
  int heroSepY = 0;
  bool showCta = false;

  int opsTop = 90;
  int opsHeight = kRowHeight;
  int opsSepY = 0;
  bool showManageRow = false;

  int settingsTop = 142;
  int settingsHeight = kRowHeight;

  int footerDividerY = 196;
  int totalHeight = 0;
};

struct AppState {
  HWND hwnd = nullptr;
  HWND trayMenuOwner = nullptr;
  HICON appIcon = nullptr;
  HICON trayIcon = nullptr;
  UINT taskbarCreated = 0;

  // Hero Card controls
  HWND lblStatus = nullptr;
  HWND lblSubtitle = nullptr;
  HWND btnCta = nullptr;

  // Operations Card controls
  HWND lblAppTitle = nullptr;
  HWND lblAppVersion = nullptr;
  HWND lblRunningPill = nullptr;
  HWND btnRestart = nullptr;

  HWND lblManageTitle = nullptr;
  HWND lblPatchLog = nullptr;
  HWND btnPatchUpdate = nullptr;
  HWND btnRollback = nullptr;
  HWND btnUninstall = nullptr;

  // Settings Card controls
  HWND chkAuto = nullptr;

  // Footer controls
  HWND lblManagerVersion = nullptr;
  HWND lblClientStatus = nullptr;
  HWND btnClientUpdate = nullptr;

  HWND tooltip = nullptr;

  HFONT fontTitle = nullptr;
  HFONT fontBold = nullptr;
  HFONT fontBody = nullptr;
  HFONT fontSmall = nullptr;
  HFONT fontPill = nullptr;
  HBRUSH brushBg = nullptr;
  HBRUSH brushCard = nullptr;
  HBRUSH brushFooter = nullptr;

  COLORREF statusColor = RGB(27, 27, 27);
  COLORREF subtitleColor = RGB(113, 113, 122);
  COLORREF patchLogColor = RGB(113, 113, 122);
  COLORREF clientStatusColor = RGB(113, 113, 122);

  std::wstring rootDir;
  std::wstring nodeExe;
  std::wstring helperCjs;
  std::wstring cliMjs;
  std::wstring customAppPath;

  // Parsed status fields
  bool elevated = false;
  bool hasInitialStatus = false;
  bool appDetected = false;
  bool appRunning = false;
  bool isPatched = false;
  bool hasBackup = false;
  bool hasLoader = false;
  bool appUpdatedSincePatch = false;
  bool canRollback = false;
  bool autostartInstalled = false;

  std::wstring appVersion;
  std::wstring appliedPatchVersion;
  std::wstring bundledPatchVersion;
  std::wstring pendingPayloadVersion;

  // Independent operation flags
  bool opBusy = false;
  bool silentRefreshing = false;
  bool restarting = false;
  std::wstring payloadStamp;
  bool checkingPatchUpdate = false;
  bool rollingBackPayload = false;
  bool checkingClientUpdate = false;
  ActionKind activeOp = ActionKind::RefreshStatus;

  // Transient / cached UI state
  HeroBadgeKind heroBadge = HeroBadgeKind::Working;
  CtaMode ctaMode = CtaMode::Hidden;
  std::wstring subtitleTooltip;
  std::wstring patchLogText;
  std::wstring patchLogTooltip;
  std::wstring clientStatusText;
  std::wstring clientStatusTooltip;
  std::wstring availableClientVersion;
  std::wstring availableClientUrl;
  bool clientUpdateCheckFailed = false;

  LayoutMetrics layout{};

  bool trayAdded = false;
  bool trayVersion4 = false;
  int dpi = 96;
  HWND hoveredCtrl = nullptr;
};

AppState g;

int S(int px) {
  return MulDiv(px, g.dpi, 96);
}

bool IsPayloadBusy() {
  return g.checkingPatchUpdate || g.rollingBackPayload;
}

bool IsLocked() {
  return g.opBusy || g.restarting || IsPayloadBusy();
}

std::wstring FileStamp(const std::wstring& filePath) {
  WIN32_FILE_ATTRIBUTE_DATA data{};
  if (!GetFileAttributesExW(filePath.c_str(), GetFileExInfoStandard, &data)) return L"";
  return std::to_wstring(data.ftLastWriteTime.dwHighDateTime) + L":" +
         std::to_wstring(data.ftLastWriteTime.dwLowDateTime) + L":" +
         std::to_wstring(data.nFileSizeLow);
}

std::wstring PayloadFilesStamp() {
  wchar_t homeBuf[MAX_PATH]{};
  DWORD n = GetEnvironmentVariableW(L"GRAVMATE_HOME_DIR", homeBuf, MAX_PATH);
  std::wstring home;
  if (n > 0 && n < MAX_PATH) {
    home.assign(homeBuf, n);
  } else {
    DWORD p = GetEnvironmentVariableW(L"USERPROFILE", homeBuf, MAX_PATH);
    if (p == 0 || p >= MAX_PATH) return L"";
    home.assign(homeBuf, p);
    home += L"\\.gravmate";
  }
  return FileStamp(home + L"\\payload\\running.json") + L"|" +
         FileStamp(home + L"\\payload\\state.json");
}

COLORREF ToneColor(Tone tone) {
  switch (tone) {
    case Tone::Info: return RGB(113, 113, 122);
    case Tone::Success: return RGB(22, 163, 74);
    case Tone::Warning: return RGB(217, 119, 6);
    case Tone::Error: return RGB(220, 38, 38);
  }
  return RGB(113, 113, 122);
}

std::wstring Utf8ToWide(const std::string& utf8) {
  if (utf8.empty()) return L"";
  int len = MultiByteToWideChar(CP_UTF8, 0, utf8.data(), (int)utf8.size(), nullptr, 0);
  if (len <= 0) return L"";
  std::wstring out(len, L'\0');
  MultiByteToWideChar(CP_UTF8, 0, utf8.data(), (int)utf8.size(), out.data(), len);
  return out;
}

std::wstring FormatShortVersion(const std::wstring& raw) {
  // Turn "2026.12.09.0234" into "12.09.0234"
  std::vector<std::wstring> parts;
  size_t start = 0;
  while (start <= raw.size()) {
    size_t dot = raw.find(L'.', start);
    if (dot == std::wstring::npos) {
      parts.push_back(raw.substr(start));
      break;
    }
    parts.push_back(raw.substr(start, dot - start));
    start = dot + 1;
  }
  if (parts.size() == 4 && parts[0].size() == 4 &&
      std::all_of(parts[0].begin(), parts[0].end(), [](wchar_t ch) { return ch >= L'0' && ch <= L'9'; })) {
    return parts[1] + L"." + parts[2] + L"." + parts[3];
  }
  return raw;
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

bool IsAntigravityRunning() {
  HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (snap == INVALID_HANDLE_VALUE) return false;
  PROCESSENTRY32W entry{};
  entry.dwSize = sizeof(entry);
  bool found = false;
  if (Process32FirstW(snap, &entry)) {
    do {
      if (_wcsicmp(entry.szExeFile, L"Antigravity.exe") == 0) {
        found = true;
        break;
      }
    } while (Process32NextW(snap, &entry));
  }
  CloseHandle(snap);
  return found;
}

std::string RunNodeHelper(const std::wstring& op, const std::wstring& appPath = L"", const std::wstring& extra = L"", bool streamProgress = false) {
  std::wstring cmd = QuoteArg(g.nodeExe) + L" " + QuoteArg(g.helperCjs) + L" " + QuoteArg(op);
  if (!appPath.empty()) {
    cmd += L" " + QuoteArg(appPath);
  } else if (!extra.empty()) {
    cmd += L" \"\"";
  }
  if (!extra.empty()) {
    cmd += L" " + QuoteArg(extra);
  }
  if (streamProgress) {
    cmd += L" --progress";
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
    return "{\"error\":\"无法启动内置 Node.js 运行时，请确认已完整安装。\"}";
  }

  std::string output;
  std::string pending;
  char buffer[4096];
  DWORD bytesRead = 0;
  auto consumeLine = [&](const std::string& rawLine) {
    std::string line = rawLine;
    if (!line.empty() && line.back() == '\r') line.pop_back();
    const std::string prefix = "GRAVMATE_PROGRESS:";
    if (line.compare(0, prefix.size(), prefix) == 0) {
      if (g.hwnd) {
        auto* label = new std::wstring(Utf8ToWide(line.substr(prefix.size())));
        if (!PostMessageW(g.hwnd, WM_PATCH_PROGRESS, 0, reinterpret_cast<LPARAM>(label))) delete label;
      }
      return;
    }
    output.append(line);
    output.push_back('\n');
  };
  while (ReadFile(hRead, buffer, sizeof(buffer), &bytesRead, nullptr) && bytesRead > 0) {
    if (!streamProgress) {
      output.append(buffer, bytesRead);
      continue;
    }
    pending.append(buffer, bytesRead);
    size_t pos = 0;
    while (true) {
      size_t nl = pending.find('\n', pos);
      if (nl == std::string::npos) {
        pending.erase(0, pos);
        break;
      }
      consumeLine(pending.substr(pos, nl - pos));
      pos = nl + 1;
    }
  }
  if (streamProgress && !pending.empty()) {
    consumeLine(pending);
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

bool JsonHasNumber(const std::string& json, const std::string& key) {
  std::string needle = "\"" + key + "\"";
  size_t pos = json.find(needle);
  if (pos == std::string::npos) return false;
  pos = json.find(':', pos + needle.size());
  if (pos == std::string::npos) return false;
  pos++;
  while (pos < json.size() && (json[pos] == ' ' || json[pos] == '\t' || json[pos] == '\r' || json[pos] == '\n')) pos++;
  return pos < json.size() && (json[pos] >= '0' && json[pos] <= '9');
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

void RegisterTooltip(HWND ctrl) {
  if (!g.tooltip || !ctrl) return;
  TOOLINFOW tool{};
  tool.cbSize = sizeof(tool);
  tool.uFlags = TTF_IDISHWND | TTF_SUBCLASS;
  tool.hwnd = g.hwnd;
  tool.uId = reinterpret_cast<UINT_PTR>(ctrl);
  tool.lpszText = LPSTR_TEXTCALLBACKW;
  SendMessageW(g.tooltip, TTM_ADDTOOLW, 0, reinterpret_cast<LPARAM>(&tool));
}

void UpdateControls();

void SetPatchLog(const std::wstring& text, Tone tone, UINT autoClearMs = 0) {
  KillTimer(g.hwnd, TIMER_CLEAR_PATCH_LOG);
  g.patchLogText = text;
  g.patchLogTooltip = text;
  g.patchLogColor = ToneColor(tone);
  if (autoClearMs > 0 && !text.empty()) {
    SetTimer(g.hwnd, TIMER_CLEAR_PATCH_LOG, autoClearMs, nullptr);
  }
}

void SetClientStatus(const std::wstring& text, Tone tone, const std::wstring& tooltip = L"", UINT autoClearMs = 0) {
  KillTimer(g.hwnd, TIMER_CLEAR_CLIENT_STATUS);
  g.clientStatusText = text;
  g.clientStatusTooltip = tooltip.empty() ? text : tooltip;
  g.clientStatusColor = ToneColor(tone);
  if (autoClearMs > 0 && !text.empty()) {
    SetTimer(g.hwnd, TIMER_CLEAR_CLIENT_STATUS, autoClearMs, nullptr);
  }
}

void ClearTransientStatuses() {
  bool changed = false;
  if (!IsPayloadBusy() && !g.patchLogText.empty()) {
    KillTimer(g.hwnd, TIMER_CLEAR_PATCH_LOG);
    g.patchLogText.clear();
    g.patchLogTooltip.clear();
    changed = true;
  }
  if (!g.checkingClientUpdate && g.availableClientUrl.empty() &&
      (g.clientUpdateCheckFailed || !g.clientStatusText.empty())) {
    KillTimer(g.hwnd, TIMER_CLEAR_CLIENT_STATUS);
    g.clientUpdateCheckFailed = false;
    g.clientStatusText.clear();
    g.clientStatusTooltip.clear();
    changed = true;
  }
  if (changed) UpdateControls();
}

void LayoutControls() {
  const bool showCta = (g.ctaMode != CtaMode::Hidden);
  const bool showManageRow = g.appDetected && g.isPatched;

  LayoutMetrics m{};
  m.showCta = showCta;
  m.showManageRow = showManageRow;

  m.heroTop = 12;
  m.heroHeight = kHeroHeaderHeight + (showCta ? kHeroCtaHeight : 0);
  m.heroSepY = m.heroTop + kHeroHeaderHeight;

  m.opsTop = m.heroTop + m.heroHeight + 10;
  m.opsHeight = showManageRow ? (kRowHeight * 2 + 1) : kRowHeight;
  m.opsSepY = m.opsTop + kRowHeight;

  m.settingsTop = m.opsTop + m.opsHeight + 10;
  m.settingsHeight = kRowHeight;

  m.footerDividerY = m.settingsTop + m.settingsHeight + 12;
  m.totalHeight = m.footerDividerY + kFooterHeight;

  const bool heightChanged = (m.totalHeight != g.layout.totalHeight);
  g.layout = m;

  // 1. Hero Card controls
  const int heroTextLeft = S(kCardLeft + 14 + 38 + 12);
  const int heroTextRight = S(kCardLeft + kCardWidth - 14 - 26);
  MoveWindow(g.lblStatus, heroTextLeft, S(m.heroTop + 14), heroTextRight - heroTextLeft, S(22), TRUE);
  MoveWindow(g.lblSubtitle, heroTextLeft, S(m.heroTop + 38), heroTextRight - heroTextLeft, S(18), TRUE);

  if (showCta) {
    MoveWindow(g.btnCta, S(kCardLeft + 14), S(m.heroSepY + 9), S(kCardWidth - 28), S(34), TRUE);
    ShowWindow(g.btnCta, SW_SHOW);
  } else {
    ShowWindow(g.btnCta, SW_HIDE);
  }

  // 2. Operations Card - Row 1: Antigravity
  const int row1Y = S(m.opsTop);
  const int row1CenterY = row1Y + S(12);
  const int btnRestartW = S(56);
  const int btnRestartX = S(kCardLeft + kCardWidth - 14) - btnRestartW;
  MoveWindow(g.btnRestart, btnRestartX, row1Y + S(8), btnRestartW, S(26), TRUE);

  const int appTitleW = MeasureLabel(g.fontBody, L"Antigravity") + S(2);
  const int appTitleX = S(kCardLeft + 14);
  MoveWindow(g.lblAppTitle, appTitleX, row1CenterY, appTitleW, S(18), TRUE);

  std::wstring verText = g.appDetected
      ? (g.appVersion.empty() || g.appVersion == L"unknown" ? L"" : g.appVersion)
      : (g.hasInitialStatus ? L"未安装" : L"");
  const int verW = verText.empty() ? 0 : (MeasureLabel(g.fontSmall, verText.c_str()) + S(4));
  const int verX = appTitleX + appTitleW + S(8);
  MoveWindow(g.lblAppVersion, verX, row1Y + S(13), verW, S(16), TRUE);
  ShowWindow(g.lblAppVersion, verText.empty() ? SW_HIDE : SW_SHOW);

  if (g.appDetected) {
    const int pillX = verX + (verW > 0 ? verW + S(6) : 0);
    const int pillW = S(56);
    const int maxPillW = btnRestartX - S(8) - pillX;
    if (maxPillW >= S(46)) {
      MoveWindow(g.lblRunningPill, pillX, row1Y + S(11), (std::min)(pillW, maxPillW), S(20), TRUE);
      ShowWindow(g.lblRunningPill, SW_SHOW);
    } else {
      ShowWindow(g.lblRunningPill, SW_HIDE);
    }
  } else {
    ShowWindow(g.lblRunningPill, SW_HIDE);
  }

  // 2. Operations Card - Row 2: Patch management
  if (showManageRow) {
    const int row2Y = S(m.opsSepY + 1);
    const bool showUpdateBtn = g.hasLoader;
    const bool showRollbackBtn = g.hasLoader && g.canRollback;

    int rightCursor = S(kCardLeft + kCardWidth - 14);
    const int smallBtnW = S(46);
    const int btnGap = S(6);

    rightCursor -= smallBtnW;
    MoveWindow(g.btnUninstall, rightCursor, row2Y + S(8), smallBtnW, S(26), TRUE);
    ShowWindow(g.btnUninstall, SW_SHOW);

    if (showRollbackBtn) {
      rightCursor -= (btnGap + smallBtnW);
      MoveWindow(g.btnRollback, rightCursor, row2Y + S(8), smallBtnW, S(26), TRUE);
      ShowWindow(g.btnRollback, SW_SHOW);
    } else {
      ShowWindow(g.btnRollback, SW_HIDE);
    }

    if (showUpdateBtn) {
      rightCursor -= (btnGap + smallBtnW);
      MoveWindow(g.btnPatchUpdate, rightCursor, row2Y + S(8), smallBtnW, S(26), TRUE);
      ShowWindow(g.btnPatchUpdate, SW_SHOW);
    } else {
      ShowWindow(g.btnPatchUpdate, SW_HIDE);
    }

    const int manageTitleX = S(kCardLeft + 14);
    const int manageTitleW = MeasureLabel(g.fontBody, L"补丁管理") + S(2);
    MoveWindow(g.lblManageTitle, manageTitleX, row2Y + S(12), manageTitleW, S(18), TRUE);
    ShowWindow(g.lblManageTitle, SW_SHOW);

    // Let long version labels use the title space while streaming progress.
    if (IsPayloadBusy()) ShowWindow(g.lblManageTitle, SW_HIDE);
    const int logX = IsPayloadBusy() ? manageTitleX : manageTitleX + manageTitleW + S(8);
    const int logW = (std::max)(0, rightCursor - S(8) - logX);
    if (!g.patchLogText.empty() && logW > S(20)) {
      MoveWindow(g.lblPatchLog, logX, row2Y + S(13), logW, S(16), TRUE);
      ShowWindow(g.lblPatchLog, SW_SHOW);
    } else {
      ShowWindow(g.lblPatchLog, SW_HIDE);
    }
  } else {
    ShowWindow(g.lblManageTitle, SW_HIDE);
    ShowWindow(g.lblPatchLog, SW_HIDE);
    ShowWindow(g.btnPatchUpdate, SW_HIDE);
    ShowWindow(g.btnRollback, SW_HIDE);
    ShowWindow(g.btnUninstall, SW_HIDE);
  }

  // 3. Settings Card
  MoveWindow(g.chkAuto, S(kCardLeft + 1), S(m.settingsTop + 1), S(kCardWidth - 2), S(kRowHeight - 2), TRUE);

  // 4. Footer Bar
  const int footerY = S(m.footerDividerY + 1);
  const int clientBtnW = g.clientUpdateCheckFailed ? S(76) : S(68);
  const int clientBtnX = S(kClientWidth - 16) - clientBtnW;
  MoveWindow(g.btnClientUpdate, clientBtnX, footerY + S(9), clientBtnW, S(26), TRUE);

  const int mgrVerW = MeasureLabel(g.fontBold, kManagerVersionLabel) + S(4);
  const int mgrVerX = S(16);
  MoveWindow(g.lblManagerVersion, mgrVerX, footerY + S(14), mgrVerW, S(16), TRUE);

  const int statusX = mgrVerX + mgrVerW + S(8);
  const int statusW = (std::max)(0, clientBtnX - S(8) - statusX);
  if (!g.clientStatusText.empty() && statusW > S(16)) {
    MoveWindow(g.lblClientStatus, statusX, footerY + S(15), statusW, S(16), TRUE);
    ShowWindow(g.lblClientStatus, SW_SHOW);
  } else {
    ShowWindow(g.lblClientStatus, SW_HIDE);
  }

  // Resize window smoothly if total height changed
  if (heightChanged && g.hwnd) {
    DWORD style = static_cast<DWORD>(GetWindowLongPtrW(g.hwnd, GWL_STYLE));
    DWORD exStyle = static_cast<DWORD>(GetWindowLongPtrW(g.hwnd, GWL_EXSTYLE));
    RECT wr{0, 0, S(kClientWidth), S(m.totalHeight)};
    AdjustWindowRectEx(&wr, style, FALSE, exStyle);
    SetWindowPos(g.hwnd, nullptr, 0, 0, wr.right - wr.left, wr.bottom - wr.top,
                 SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
  }

  if (g.hwnd) {
    RedrawWindow(g.hwnd, nullptr, nullptr,
                 RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_UPDATENOW);
  }
}

void UpdateControls() {
  const bool locked = IsLocked();
  const bool hasPendingRestart = g.appDetected && g.isPatched && g.hasLoader &&
      !g.pendingPayloadVersion.empty() && g.pendingPayloadVersion != g.appliedPatchVersion;

  std::wstring statusText;
  std::wstring subtitleText;
  g.subtitleTooltip.clear();
  g.statusColor = RGB(27, 27, 27);
  g.subtitleColor = RGB(113, 113, 122);
  g.ctaMode = CtaMode::Hidden;
  std::wstring ctaTitle;

  if (!g.hasInitialStatus) {
    statusText = L"正在检测安装…";
    subtitleText = L"正在查找 Antigravity 安装目录";
    g.heroBadge = HeroBadgeKind::Working;
  } else if (g.restarting) {
    statusText = L"正在重启 Antigravity…";
    subtitleText = L"请稍候，正在重新启动应用";
    g.heroBadge = HeroBadgeKind::Working;
  } else if (g.opBusy && g.activeOp == ActionKind::Apply) {
    statusText = L"正在安装补丁…";
    subtitleText = L"正在检查写入权限并准备补丁";
    g.heroBadge = HeroBadgeKind::Working;
  } else if (g.opBusy && g.activeOp == ActionKind::Restore) {
    statusText = L"正在卸载补丁…";
    subtitleText = L"正在还原 Antigravity 原始文件";
    g.heroBadge = HeroBadgeKind::Working;
  } else if (!g.appDetected) {
    statusText = L"未检测到 Antigravity";
    subtitleText = L"请先安装 Antigravity 或手动选择安装目录";
    g.heroBadge = HeroBadgeKind::NotFound;
    g.ctaMode = CtaMode::BrowseApp;
    ctaTitle = L"选择 Antigravity 目录…";
  } else if (g.isPatched) {
    if (!g.hasLoader) {
      statusText = L"需重新安装补丁";
      g.statusColor = RGB(217, 119, 6);
      subtitleText = g.appliedPatchVersion.empty()
          ? L"旧版补丁 · 需升级加载器"
          : (L"旧版 " + FormatShortVersion(g.appliedPatchVersion) + L" · 需升级加载器");
      g.subtitleColor = RGB(217, 119, 6);
      g.subtitleTooltip = g.appliedPatchVersion;
      g.heroBadge = HeroBadgeKind::Warning;
      g.ctaMode = CtaMode::Reinstall;
      ctaTitle = L"重新安装补丁";
    } else if (hasPendingRestart) {
      statusText = L"新补丁待生效";
      g.statusColor = RGB(217, 119, 6);
      subtitleText = g.appliedPatchVersion.empty()
          ? FormatShortVersion(g.pendingPayloadVersion)
          : (FormatShortVersion(g.appliedPatchVersion) + L" → " + FormatShortVersion(g.pendingPayloadVersion));
      g.subtitleColor = RGB(217, 119, 6);
      g.subtitleTooltip = g.appliedPatchVersion.empty()
          ? g.pendingPayloadVersion
          : (g.appliedPatchVersion + L" → " + g.pendingPayloadVersion);
      g.heroBadge = HeroBadgeKind::PendingRestart;
      g.ctaMode = CtaMode::RestartToApply;
      ctaTitle = L"重启 Antigravity";
    } else {
      statusText = L"补丁已生效";
      std::wstring rawVer = !g.appliedPatchVersion.empty()
          ? g.appliedPatchVersion
          : (!g.bundledPatchVersion.empty() ? g.bundledPatchVersion : L"已安装");
      subtitleText = FormatShortVersion(rawVer);
      g.subtitleTooltip = rawVer;
      g.heroBadge = HeroBadgeKind::Healthy;
    }
  } else {
    if (g.appUpdatedSincePatch) {
      statusText = L"需重新安装补丁";
      g.statusColor = RGB(217, 119, 6);
      subtitleText = L"Antigravity 已更新，需要重新应用补丁";
      g.heroBadge = HeroBadgeKind::Warning;
      g.ctaMode = CtaMode::Reinstall;
      ctaTitle = L"重新安装补丁";
    } else {
      statusText = L"未安装补丁";
      subtitleText = L"点击下方按钮为 Antigravity 安装补丁";
      g.heroBadge = HeroBadgeKind::Inactive;
      g.ctaMode = CtaMode::Install;
      ctaTitle = L"安装补丁";
    }
  }

  SetWindowTextW(g.lblStatus, statusText.c_str());
  SetWindowTextW(g.lblSubtitle, subtitleText.c_str());

  if (g.ctaMode != CtaMode::Hidden) {
    SetWindowTextW(g.btnCta, ctaTitle.c_str());
    EnableWindow(g.btnCta, !locked);
  }

  // Row 1: Antigravity
  std::wstring verText = g.appDetected
      ? (g.appVersion.empty() || g.appVersion == L"unknown" ? L"" : g.appVersion)
      : (g.hasInitialStatus ? L"未安装" : L"");
  SetWindowTextW(g.lblAppVersion, verText.c_str());
  SetWindowTextW(g.btnRestart, g.restarting ? L"重启中…" : (g.appRunning ? L"重启" : L"打开"));
  EnableWindow(g.btnRestart, g.appDetected && !locked);

  // Row 2: Patch management
  SetWindowTextW(g.lblPatchLog, g.patchLogText.c_str());
  SetWindowTextW(g.btnPatchUpdate, L"更新");
  EnableWindow(g.btnPatchUpdate, g.appDetected && g.isPatched && g.hasLoader && !locked);
  EnableWindow(g.btnRollback, g.appDetected && g.isPatched && g.hasLoader && g.canRollback && !locked);
  EnableWindow(g.btnUninstall, g.appDetected && g.isPatched && g.hasBackup && !locked);

  // Settings
  EnableWindow(g.chkAuto, !locked);

  // Footer
  SetWindowTextW(g.lblClientStatus, g.clientStatusText.c_str());
  if (!g.availableClientUrl.empty()) {
    SetWindowTextW(g.btnClientUpdate, L"前往下载");
    EnableWindow(g.btnClientUpdate, TRUE);
  } else if (g.clientUpdateCheckFailed) {
    SetWindowTextW(g.btnClientUpdate, L"前往发布页");
    EnableWindow(g.btnClientUpdate, TRUE);
  } else {
    SetWindowTextW(g.btnClientUpdate, L"检查更新");
    EnableWindow(g.btnClientUpdate, !g.checkingClientUpdate);
  }

  EnableMenuItem(GetSystemMenu(g.hwnd, FALSE), SC_EXIT_GRAVMATE, MF_BYCOMMAND | (locked ? MF_GRAYED : MF_ENABLED));

  LayoutControls();
}

void DispatchAction(ActionKind kind) {
  if (kind == ActionKind::SilentRefresh) {
    if (g.silentRefreshing || IsLocked()) return;
    g.silentRefreshing = true;
    std::wstring appPath = g.customAppPath;
    std::thread([appPath]() {
      auto* res = new HelperResult{};
      res->kind = ActionKind::SilentRefresh;
      res->statusJson = RunNodeHelper(L"status", appPath);
      if (!PostMessageW(g.hwnd, WM_HELPER_DONE, 0, reinterpret_cast<LPARAM>(res))) delete res;
    }).detach();
    return;
  }

  if (kind == ActionKind::CheckClientUpdate) {
    if (g.checkingClientUpdate) return;
    g.checkingClientUpdate = true;
    g.availableClientUrl.clear();
    g.availableClientVersion.clear();
    g.clientUpdateCheckFailed = false;
    SetClientStatus(L"正在检查…", Tone::Info);
    UpdateControls();
    std::thread([]() {
      auto* res = new HelperResult{};
      res->kind = ActionKind::CheckClientUpdate;
      res->actionJson = RunNodeHelper(L"check-update");
      if (!PostMessageW(g.hwnd, WM_HELPER_DONE, 0, reinterpret_cast<LPARAM>(res))) delete res;
    }).detach();
    return;
  }

  if (kind == ActionKind::SilentCheckClientUpdate) {
    if (g.checkingClientUpdate) return;
    g.checkingClientUpdate = true;
    std::thread([]() {
      auto* res = new HelperResult{};
      res->kind = ActionKind::SilentCheckClientUpdate;
      res->actionJson = RunNodeHelper(L"check-update");
      if (!PostMessageW(g.hwnd, WM_HELPER_DONE, 0, reinterpret_cast<LPARAM>(res))) delete res;
    }).detach();
    return;
  }

  if (kind == ActionKind::PatchUpdate || kind == ActionKind::PatchRollback) {
    if (IsLocked()) return;
    if (kind == ActionKind::PatchUpdate) {
      g.checkingPatchUpdate = true;
      SetPatchLog(L"检查更新中…", Tone::Info);
    } else {
      g.rollingBackPayload = true;
      SetPatchLog(L"回滚中…", Tone::Info);
    }
    UpdateControls();
    std::wstring appPath = g.customAppPath;
    std::thread([kind, appPath]() {
      auto* res = new HelperResult{};
      res->kind = kind;
      res->actionJson = RunNodeHelper(
          kind == ActionKind::PatchUpdate ? L"patch-update" : L"patch-rollback",
          appPath, L"", kind == ActionKind::PatchUpdate);
      res->statusJson = RunNodeHelper(L"status", appPath);
      if (!PostMessageW(g.hwnd, WM_HELPER_DONE, 0, reinterpret_cast<LPARAM>(res))) delete res;
    }).detach();
    return;
  }

  if (IsLocked()) return;
  g.activeOp = kind;
  if (kind == ActionKind::Restart) {
    g.restarting = true;
  } else {
    g.opBusy = true;
  }
  UpdateControls();

  bool currentlyAuto = g.autostartInstalled;
  std::wstring appPath = g.customAppPath;
  std::wstring cliMjs = g.cliMjs;

  std::thread([kind, currentlyAuto, appPath, cliMjs]() {
    auto* res = new HelperResult{};
    res->kind = kind;
    if (kind == ActionKind::Restart) {
      res->actionJson = RunNodeHelper(L"restart", appPath);
      res->statusJson = RunNodeHelper(L"status", appPath);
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
    if (!PostMessageW(g.hwnd, WM_HELPER_DONE, 0, reinterpret_cast<LPARAM>(res))) delete res;
  }).detach();
}

void ParseStatusJson(const std::string& statusJson) {
  if (statusJson.empty()) return;
  g.hasInitialStatus = true;
  std::string statusErr = JsonGetString(statusJson, "error");
  std::string appPath = JsonGetString(statusJson, "appPath");
  g.appDetected = statusErr.empty() && !appPath.empty();
  g.appRunning = g.appDetected && IsAntigravityRunning();
  if (!g.appDetected) {
    g.isPatched = false;
    g.hasBackup = false;
    g.hasLoader = false;
    g.appUpdatedSincePatch = false;
    g.canRollback = false;
    g.appVersion.clear();
    g.appliedPatchVersion.clear();
    g.bundledPatchVersion.clear();
    g.pendingPayloadVersion.clear();
    return;
  }
  g.isPatched = JsonGetBool(statusJson, "isPatched");
  g.hasBackup = JsonGetBool(statusJson, "hasBackup");
  g.hasLoader = JsonHasNumber(statusJson, "loaderVersion");
  g.appUpdatedSincePatch = JsonGetBool(statusJson, "appUpdatedSincePatch");
  g.canRollback = JsonGetBool(statusJson, "canRollback");
  g.appVersion = Utf8ToWide(JsonGetString(statusJson, "version"));
  g.appliedPatchVersion = Utf8ToWide(JsonGetString(statusJson, "appliedPatchVersion"));
  g.bundledPatchVersion = Utf8ToWide(JsonGetString(statusJson, "bundledPatchVersion"));
  g.pendingPayloadVersion = Utf8ToWide(JsonGetString(statusJson, "pendingPayloadVersion"));
}

// Keep native keyboard navigation and high-contrast rendering in confirmation dialogs.
LRESULT CALLBACK ConfirmSubclass(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp, UINT_PTR id, DWORD_PTR) {
  if (msg == WM_NCDESTROY) RemoveWindowSubclass(hwnd, ConfirmSubclass, id);
  if (msg == WM_NOTIFY && lp) {
    auto* draw = reinterpret_cast<NMCUSTOMDRAW*>(lp);
    if (draw->hdr.code == NM_CUSTOMDRAW && draw->hdr.idFrom == IDYES && draw->dwDrawStage == CDDS_PREPAINT) {
      SetTextColor(draw->hdc, RGB(190, 35, 35));
      return CDRF_NEWFONT;
    }
  }
  return DefSubclassProc(hwnd, msg, wp, lp);
}

HRESULT CALLBACK ConfigureDialog(HWND hwnd, UINT msg, WPARAM, LPARAM, LONG_PTR admin) {
  if (msg != TDN_CREATED) return S_OK;
  if (admin) {
    SendMessageW(hwnd, TDM_SET_BUTTON_ELEVATION_REQUIRED_STATE, IDYES, TRUE);
  } else {
    HIGHCONTRASTW hc{sizeof(hc)};
    if (SystemParametersInfoW(SPI_GETHIGHCONTRAST, sizeof(hc), &hc, 0) && !(hc.dwFlags & HCF_HIGHCONTRASTON))
      SetWindowSubclass(hwnd, ConfirmSubclass, 1, 0);
  }
  return S_OK;
}

bool ConfirmAction(const wchar_t* title, const wchar_t* message, const wchar_t* action, bool admin = false) {
  TASKDIALOG_BUTTON buttons[] = {{IDCANCEL, L"取消"}, {IDYES, action}};
  TASKDIALOGCONFIG config{};
  config.cbSize = sizeof(config);
  config.hwndParent = g.hwnd;
  config.dwFlags = TDF_ALLOW_DIALOG_CANCELLATION | TDF_POSITION_RELATIVE_TO_WINDOW;
  config.pszWindowTitle = L"GravMate";
  config.pszMainIcon = admin ? TD_SHIELD_ICON : TD_WARNING_ICON;
  config.pszMainInstruction = title;
  config.pszContent = message;
  config.pButtons = buttons;
  config.cButtons = 2;
  config.nDefaultButton = IDCANCEL;
  config.pfCallback = ConfigureDialog;
  config.lpCallbackData = admin;
  int choice = IDCANCEL;
  if (FAILED(TaskDialogIndirect(&config, &choice, nullptr, nullptr)))
    choice = MessageBoxW(g.hwnd, message, title, MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2);
  return choice == IDYES;
}

void OfferAdminRestart() {
  if (!ConfirmAction(L"无法写入 Antigravity 安装目录",
      L"请先保存工作。Windows 将请求管理员授权。重新打开 GravMate 后，请确认安装目录并重试刚才的操作。",
      L"以管理员身份重新启动", true)) return;
  wchar_t executable[MAX_PATH]{};
  DWORD length = GetModuleFileNameW(nullptr, executable, MAX_PATH);
  std::wstring args = g.customAppPath.empty() ? L"" : L"--app-dir " + QuoteArg(g.customAppPath);
  SHELLEXECUTEINFOW launch{};
  launch.cbSize = sizeof(launch);
  launch.fMask = SEE_MASK_FLAG_NO_UI;
  launch.hwnd = g.hwnd;
  launch.lpVerb = L"runas";
  launch.lpFile = executable;
  launch.lpParameters = args.c_str();
  launch.nShow = SW_SHOWNORMAL;
  if (length && length < MAX_PATH && ShellExecuteExW(&launch)) {
    PostMessageW(g.hwnd, WM_SYSCOMMAND, SC_EXIT_GRAVMATE, 0);
    return;
  }
  if (GetLastError() != ERROR_CANCELLED)
    MessageBoxW(g.hwnd, L"未能重新启动 GravMate。请右键程序并选择「以管理员身份运行」。", L"GravMate", MB_OK | MB_ICONWARNING);
}

void UpdateTrayTooltip(const std::wstring& tip);

void ApplyHelperResult(const HelperResult& res) {
  const std::string actionError = JsonGetString(res.actionJson, "error");
  if (!actionError.empty()) {
    OutputDebugStringW((L"GravMate: " + Utf8ToWide(actionError) + L"\n").c_str());
  }

  if (res.kind == ActionKind::CheckClientUpdate) {
    g.checkingClientUpdate = false;
    const std::string latest = JsonGetString(res.actionJson, "latestVersion");
    const std::string url = JsonGetString(res.actionJson, "releaseUrl");
    if (!actionError.empty() || latest.empty() || url.empty()) {
      g.clientUpdateCheckFailed = true;
      std::wstring detail = actionError.empty() ? L"检查更新失败，请稍后重试。" : Utf8ToWide(actionError);
      SetClientStatus(L"检查失败", Tone::Error, detail, 12000);
    } else if (JsonGetBool(res.actionJson, "updateAvailable")) {
      g.availableClientVersion = Utf8ToWide(latest);
      g.availableClientUrl = Utf8ToWide(url);
      SetClientStatus(L"发现 " + g.availableClientVersion, Tone::Warning);
      UpdateTrayTooltip(L"GravMate · 发现新版本 v" + g.availableClientVersion);
      UpdateControls();
      std::wstring msg = L"发现 GravMate 客户端 " + g.availableClientVersion + L"。\n是否前往下载页面获取最新客户端？";
      if (MessageBoxW(g.hwnd, msg.c_str(), L"发现新版本", MB_YESNO | MB_ICONINFORMATION) == IDYES) {
        ShellExecuteW(g.hwnd, L"open", g.availableClientUrl.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
      }
      return;
    } else {
      SetClientStatus(L"已是最新", Tone::Info, L"", 6000);
    }
    UpdateControls();
    return;
  }

  if (res.kind == ActionKind::SilentCheckClientUpdate) {
    g.checkingClientUpdate = false;
    const std::string latest = JsonGetString(res.actionJson, "latestVersion");
    const std::string url = JsonGetString(res.actionJson, "releaseUrl");
    if (!actionError.empty() || latest.empty() || url.empty()) {
      return;
    }
    if (JsonGetBool(res.actionJson, "updateAvailable")) {
      g.availableClientVersion = Utf8ToWide(latest);
      g.availableClientUrl = Utf8ToWide(url);
      g.clientUpdateCheckFailed = false;
      SetClientStatus(L"发现 " + g.availableClientVersion, Tone::Warning);
      UpdateTrayTooltip(L"GravMate · 发现新版本 v" + g.availableClientVersion);
      UpdateControls();
    } else if (!g.availableClientUrl.empty()) {
      g.availableClientUrl.clear();
      g.availableClientVersion.clear();
      g.clientStatusText.clear();
      g.clientStatusTooltip.clear();
      UpdateTrayTooltip(L"GravMate");
      UpdateControls();
    }
    return;
  }

  if (res.kind == ActionKind::PatchUpdate || res.kind == ActionKind::PatchRollback) {
    if (res.kind == ActionKind::PatchUpdate) g.checkingPatchUpdate = false;
    else g.rollingBackPayload = false;

    ParseStatusJson(res.statusJson);
    if (!actionError.empty()) {
      SetPatchLog(Utf8ToWide(actionError), Tone::Error, 10000);
    } else {
      bool updated = JsonGetBool(res.actionJson, "updated");
      bool requiresRestart = JsonGetBool(res.actionJson, "requiresRestart");
      std::string reason = JsonGetString(res.actionJson, "reason");
      std::string message = JsonGetString(res.actionJson, "message");
      if (updated || requiresRestart) {
        SetPatchLog(L"", Tone::Info);
      } else if (reason == "up-to-date" || reason == "older-than-seen") {
        SetPatchLog(L"已是最新", Tone::Info, 6000);
      } else {
        SetPatchLog(message.empty() ? L"补丁操作失败" : Utf8ToWide(message), Tone::Error, 10000);
      }
    }
    UpdateControls();
    return;
  }

  if (res.kind == ActionKind::SilentRefresh) {
    g.silentRefreshing = false;
    if (!IsLocked() && !res.statusJson.empty()) {
      g.payloadStamp = PayloadFilesStamp();
      ParseStatusJson(res.statusJson);
      UpdateControls();
    }
    return;
  }

  if (res.kind == ActionKind::Restart) {
    g.restarting = false;
    ParseStatusJson(res.statusJson);
    if (!actionError.empty()) {
      MessageBoxW(g.hwnd, Utf8ToWide(actionError).c_str(), L"重启失败", MB_OK | MB_ICONWARNING);
    }
    UpdateControls();
    return;
  }

  g.opBusy = false;
  g.payloadStamp = PayloadFilesStamp();
  ParseStatusJson(res.statusJson);
  if (!res.autoJson.empty() && JsonGetString(res.autoJson, "error").empty()) {
    g.autostartInstalled = JsonGetBool(res.autoJson, "installed");
  }

  if (!actionError.empty() && (res.kind == ActionKind::Apply || res.kind == ActionKind::Restore || res.kind == ActionKind::ToggleAutostart)) {
    if (!g.elevated && JsonGetBool(res.actionJson, "needsAdministrator")) {
      OfferAdminRestart();
    } else {
      MessageBoxW(g.hwnd, Utf8ToWide(actionError).c_str(), L"GravMate", MB_OK | MB_ICONWARNING);
    }
  }
  UpdateControls();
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

void UpdateTrayTooltip(const std::wstring& tip) {
  if (!g.trayAdded) return;
  auto icon = TrayIconData();
  icon.uFlags = NIF_TIP | NIF_SHOWTIP;
  lstrcpynW(icon.szTip, tip.c_str(), static_cast<int>(std::size(icon.szTip)));
  Shell_NotifyIconW(NIM_MODIFY, &icon);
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
  if (!IsLocked()) {
    g.appRunning = g.appDetected && IsAntigravityRunning();
    UpdateControls();
  }
}

void HandleCommand(int id) {
  if (id == IDM_OPEN_PANEL) {
    ShowPanel();
    return;
  }
  if (id == IDM_OPEN_CLIENT_UPDATE) {
    if (!g.availableClientUrl.empty()) {
      ShellExecuteW(g.hwnd, L"open", g.availableClientUrl.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
    }
    return;
  }
  if (!IsWindowEnabled(g.hwnd)) return;

  switch (id) {
    case IDC_BTN_CTA:
      switch (g.ctaMode) {
        case CtaMode::Install:
        case CtaMode::Reinstall:
          DispatchAction(ActionKind::Apply);
          break;
        case CtaMode::RestartToApply:
          if (g.appDetected) DispatchAction(ActionKind::Restart);
          break;
        case CtaMode::BrowseApp:
          BrowseCustomFolder();
          break;
        case CtaMode::Hidden:
          break;
      }
      break;
    case IDM_INSTALL_PATCH:
      if (!IsLocked()) DispatchAction(ActionKind::Apply);
      break;
    case IDC_BTN_RESTART:
      if (g.appDetected && !IsLocked()) DispatchAction(ActionKind::Restart);
      break;
    case IDC_BTN_PATCH_UPDATE:
      DispatchAction(ActionKind::PatchUpdate);
      break;
    case IDC_BTN_ROLLBACK:
      if (g.canRollback && !IsLocked() &&
          MessageBoxW(g.hwnd, L"将切回上一可用云端版本或内置基线，重启 Antigravity 后生效。",
                      L"回滚补丁到上一版本？", MB_YESNO | MB_ICONQUESTION | MB_SETFOREGROUND) == IDYES) {
        DispatchAction(ActionKind::PatchRollback);
      }
      break;
    case IDC_BTN_UNINSTALL:
      if (g.isPatched && g.hasBackup && !IsLocked()) {
        const wchar_t* msg = g.appRunning
            ? L"请先保存工作。权限检查通过并准备好备份后，将退出 Antigravity。还原成功后将关闭自动恢复补丁。"
            : L"将还原 Antigravity 原始文件。还原成功后将关闭自动恢复补丁。";
        if (ConfirmAction(L"卸载补丁并还原原版？", msg, g.appRunning ? L"退出并卸载" : L"卸载")) {
          DispatchAction(ActionKind::Restore);
        }
      }
      break;
    case IDC_CHK_AUTO:
      if (!IsLocked()) DispatchAction(ActionKind::ToggleAutostart);
      break;
    case IDC_BTN_CLIENT_UPDATE:
      if (!g.availableClientUrl.empty()) {
        ShellExecuteW(g.hwnd, L"open", g.availableClientUrl.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
      } else if (g.clientUpdateCheckFailed) {
        ShellExecuteW(g.hwnd, L"open", kReleasesFallbackUrl, nullptr, nullptr, SW_SHOWNORMAL);
        KillTimer(g.hwnd, TIMER_CLEAR_CLIENT_STATUS);
        g.clientUpdateCheckFailed = false;
        g.clientStatusText.clear();
        g.clientStatusTooltip.clear();
        UpdateControls();
      } else {
        DispatchAction(ActionKind::CheckClientUpdate);
      }
      break;
    case IDM_EXIT:
      if (!IsLocked()) DestroyWindow(g.hwnd);
      break;
  }
}

void ShowTrayMenu(POINT point) {
  if (!IsWindowEnabled(g.hwnd)) return;
  HMENU menu = CreatePopupMenu();
  if (!menu) return;

  const bool locked = IsLocked();
  UINT avail = locked ? MF_GRAYED : MF_ENABLED;
  const bool needInstall = (g.ctaMode == CtaMode::Install || g.ctaMode == CtaMode::Reinstall);

  AppendMenuW(menu, MF_STRING, IDM_OPEN_PANEL, L"打开主界面");
  SetMenuDefaultItem(menu, IDM_OPEN_PANEL, FALSE);
  if (!g.availableClientUrl.empty() && !g.availableClientVersion.empty()) {
    std::wstring updateTitle = L"更新 GravMate v" + g.availableClientVersion + L" · 前往下载";
    AppendMenuW(menu, MF_STRING, IDM_OPEN_CLIENT_UPDATE, updateTitle.c_str());
  }
  AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);

  if (needInstall) {
    const wchar_t* installTitle = (g.ctaMode == CtaMode::Reinstall) ? L"重新安装补丁" : L"安装补丁";
    AppendMenuW(menu, MF_STRING | (g.appDetected ? avail : MF_GRAYED), IDM_INSTALL_PATCH, installTitle);
  }
  const wchar_t* restartTitle = g.restarting ? L"正在重启…" : (g.appRunning ? L"重启 Antigravity" : L"打开 Antigravity");
  AppendMenuW(menu, MF_STRING | (g.appDetected ? avail : MF_GRAYED), IDC_BTN_RESTART, restartTitle);

  AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
  AppendMenuW(menu, MF_STRING | avail | (g.autostartInstalled ? MF_CHECKED : MF_UNCHECKED),
              IDC_CHK_AUTO, L"自动恢复补丁（开机自启）");
  AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
  AppendMenuW(menu, MF_STRING | avail, IDM_EXIT, L"退出 GravMate");

  HWND menuOwner = g.trayMenuOwner ? g.trayMenuOwner : g.hwnd;
  SetForegroundWindow(menuOwner);
  UINT command = TrackPopupMenu(menu, TPM_RIGHTBUTTON | TPM_RETURNCMD | TPM_NONOTIFY,
                                point.x, point.y, 0, menuOwner, nullptr);
  PostMessageW(menuOwner, WM_NULL, 0, 0);
  DestroyMenu(menu);
  if (command) {
    HandleCommand(static_cast<int>(command));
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

void DrawHeroStatusBadge(Gdiplus::Graphics& gfx, float cx, float cy, float radius) {
  const float d = radius * 2.0f;
  const float x = cx - radius;
  const float y = cy - radius;

  switch (g.heroBadge) {
    case HeroBadgeKind::Healthy: {
      Gdiplus::SolidBrush fill(Gdiplus::Color(255, 34, 197, 94));
      gfx.FillEllipse(&fill, x, y, d, d);
      Gdiplus::Pen check(Gdiplus::Color(255, 255, 255, 255), static_cast<float>(S(2)));
      check.SetLineCap(Gdiplus::LineCapRound, Gdiplus::LineCapRound, Gdiplus::DashCapRound);
      check.SetLineJoin(Gdiplus::LineJoinRound);
      Gdiplus::PointF pts[3] = {
          {cx - radius * 0.42f, cy + radius * 0.04f},
          {cx - radius * 0.10f, cy + radius * 0.36f},
          {cx + radius * 0.46f, cy - radius * 0.32f},
      };
      gfx.DrawLines(&check, pts, 3);
      break;
    }
    case HeroBadgeKind::PendingRestart:
    case HeroBadgeKind::Warning: {
      Gdiplus::SolidBrush fill(Gdiplus::Color(255, 245, 158, 11));
      gfx.FillEllipse(&fill, x, y, d, d);
      Gdiplus::Pen mark(Gdiplus::Color(255, 255, 255, 255), static_cast<float>(S(2)));
      mark.SetLineCap(Gdiplus::LineCapRound, Gdiplus::LineCapRound, Gdiplus::DashCapRound);
      gfx.DrawLine(&mark, cx, cy - radius * 0.42f, cx, cy + radius * 0.10f);
      Gdiplus::SolidBrush dot(Gdiplus::Color(255, 255, 255, 255));
      float dotR = static_cast<float>(S(1));
      gfx.FillEllipse(&dot, cx - dotR, cy + radius * 0.32f - dotR, dotR * 2.0f, dotR * 2.0f);
      break;
    }
    case HeroBadgeKind::Inactive:
    case HeroBadgeKind::NotFound: {
      Gdiplus::SolidBrush fill(Gdiplus::Color(255, 196, 196, 202));
      gfx.FillEllipse(&fill, x, y, d, d);
      Gdiplus::Pen dash(Gdiplus::Color(255, 255, 255, 255), static_cast<float>(S(2)));
      dash.SetLineCap(Gdiplus::LineCapRound, Gdiplus::LineCapRound, Gdiplus::DashCapRound);
      gfx.DrawLine(&dash, cx - radius * 0.38f, cy, cx + radius * 0.38f, cy);
      break;
    }
    case HeroBadgeKind::Working: {
      Gdiplus::Pen track(Gdiplus::Color(255, 224, 224, 228), static_cast<float>(S(2)));
      gfx.DrawEllipse(&track, x + 1.0f, y + 1.0f, d - 2.0f, d - 2.0f);
      Gdiplus::Pen arc(Gdiplus::Color(255, 0, 95, 184), static_cast<float>(S(2)));
      arc.SetLineCap(Gdiplus::LineCapRound, Gdiplus::LineCapRound, Gdiplus::DashCapRound);
      gfx.DrawArc(&arc, x + 1.0f, y + 1.0f, d - 2.0f, d - 2.0f, -60.0f, 120.0f);
      break;
    }
    case HeroBadgeKind::None:
      break;
  }
}

void DrawRunningPill(const DRAWITEMSTRUCT& item) {
  HDC hdc = item.hDC;
  RECT rc = item.rcItem;
  int w = rc.right - rc.left;
  int h = rc.bottom - rc.top;
  if (w <= 0 || h <= 0) return;

  HDC memDc = CreateCompatibleDC(hdc);
  HBITMAP bmp = CreateCompatibleBitmap(hdc, w, h);
  HGDIOBJ oldBmp = SelectObject(memDc, bmp);

  RECT localRc{0, 0, w, h};
  FillRect(memDc, &localRc, g.brushCard);

  {
    Gdiplus::Graphics gfx(memDc);
    gfx.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
    gfx.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);

    Gdiplus::GraphicsPath path;
    float r = static_cast<float>(h) * 0.5f;
    AddRoundRectPath(path, 0.5f, 0.5f, static_cast<float>(w) - 1.0f, static_cast<float>(h) - 1.0f, r);
    Gdiplus::SolidBrush bg(g.appRunning
        ? Gdiplus::Color(32, 34, 197, 94)
        : Gdiplus::Color(36, 142, 142, 147));
    gfx.FillPath(&bg, &path);

    float dotD = static_cast<float>(S(6));
    float dotX = static_cast<float>(S(8));
    float dotY = (static_cast<float>(h) - dotD) * 0.5f;
    Gdiplus::SolidBrush dot(g.appRunning
        ? Gdiplus::Color(255, 34, 197, 94)
        : Gdiplus::Color(255, 161, 161, 170));
    gfx.FillEllipse(&dot, dotX, dotY, dotD, dotD);
  }

  SetBkMode(memDc, TRANSPARENT);
  HGDIOBJ oldFont = SelectObject(memDc, g.fontPill);
  SetTextColor(memDc, g.appRunning ? RGB(22, 163, 74) : RGB(113, 113, 122));
  RECT textRc{S(18), 0, w - S(6), h};
  DrawTextW(memDc, g.appRunning ? L"运行中" : L"未运行", -1, &textRc,
            DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
  SelectObject(memDc, oldFont);

  BitBlt(hdc, rc.left, rc.top, w, h, memDc, 0, 0, SRCCOPY);
  SelectObject(memDc, oldBmp);
  DeleteObject(bmp);
  DeleteDC(memDc);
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

void DrawFluentButton(const DRAWITEMSTRUCT* dis, bool isPrimary, bool isSmall, bool isDestructive, HBRUSH parentBrush) {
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
  FillRect(memDc, &localRc, parentBrush);

  {
    Gdiplus::Graphics gfx(memDc);
    gfx.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
    gfx.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);

    Gdiplus::GraphicsPath path;
    float radius = static_cast<float>(S(6));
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
        fillCol = Gdiplus::Color(255, 245, 245, 246);
        borderCol = Gdiplus::Color(255, 232, 232, 235);
      } else if (pressed) {
        fillCol = Gdiplus::Color(255, 234, 234, 238);
        borderCol = Gdiplus::Color(255, 212, 212, 218);
      } else if (hovered) {
        fillCol = Gdiplus::Color(255, 242, 242, 246);
        borderCol = Gdiplus::Color(255, 214, 214, 220);
      } else {
        fillCol = Gdiplus::Color(255, 248, 248, 250);
        borderCol = Gdiplus::Color(255, 224, 224, 228);
      }
    }

    Gdiplus::SolidBrush fillBrush(fillCol);
    Gdiplus::Pen borderPen(borderCol, 1.0f);
    gfx.FillPath(&fillBrush, &path);
    gfx.DrawPath(&borderPen, &path);
  }

  wchar_t text[128]{};
  GetWindowTextW(dis->hwndItem, text, 128);
  SetBkMode(memDc, TRANSPARENT);
  HFONT font = isSmall ? g.fontSmall : g.fontBody;
  HGDIOBJ oldFont = SelectObject(memDc, font);
  if (isPrimary) {
    SetTextColor(memDc, disabled ? RGB(145, 145, 145) : RGB(255, 255, 255));
  } else if (isDestructive) {
    SetTextColor(memDc, disabled ? RGB(180, 180, 184) : RGB(220, 38, 38));
  } else {
    SetTextColor(memDc, disabled ? RGB(160, 160, 165) : RGB(27, 27, 27));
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

  wchar_t text[128]{};
  GetWindowTextW(dis->hwndItem, text, 128);
  SetBkMode(memDc, TRANSPARENT);
  HGDIOBJ oldFont = SelectObject(memDc, g.fontBody);
  SetTextColor(memDc, disabled ? RGB(155, 155, 155) : RGB(27, 27, 27));
  RECT textRc{S(14), 0, w - S(64), h};
  DrawTextW(memDc, text, -1, &textRc, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
  SelectObject(memDc, oldFont);

  {
    Gdiplus::Graphics gfx(memDc);
    gfx.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
    gfx.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);

    float tw = static_cast<float>(S(38));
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
  g.fontPill = CreateFontW(-S(10), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE,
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
      g.brushFooter = CreateSolidBrush(RGB(248, 248, 248));

      g.tooltip = CreateWindowExW(0, TOOLTIPS_CLASSW, nullptr, WS_POPUP | TTS_NOPREFIX,
          CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, hwnd, nullptr, nullptr, nullptr);

      // 1. Hero Card controls
      g.lblStatus = CreateWindowExW(0, L"STATIC", L"正在检测安装…",
          WS_CHILD | WS_VISIBLE | SS_ENDELLIPSIS, 0, 0, 0, 0, hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblStatus, WM_SETFONT, (WPARAM)g.fontTitle, TRUE);

      g.lblSubtitle = CreateWindowExW(0, L"STATIC", L"正在查找 Antigravity 安装目录",
          WS_CHILD | WS_VISIBLE | SS_NOTIFY | SS_ENDELLIPSIS, 0, 0, 0, 0, hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblSubtitle, WM_SETFONT, (WPARAM)g.fontSmall, TRUE);
      RegisterTooltip(g.lblSubtitle);

      g.btnCta = CreateWindowExW(0, L"BUTTON", L"安装补丁",
          WS_CHILD | WS_TABSTOP | BS_OWNERDRAW, 0, 0, 0, 0,
          hwnd, (HMENU)(INT_PTR)IDC_BTN_CTA, nullptr, nullptr);
      AttachFluentHover(g.btnCta);

      // 2. Operations Card controls
      g.lblAppTitle = CreateWindowExW(0, L"STATIC", L"Antigravity",
          WS_CHILD | WS_VISIBLE, 0, 0, 0, 0, hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblAppTitle, WM_SETFONT, (WPARAM)g.fontBody, TRUE);

      g.lblAppVersion = CreateWindowExW(0, L"STATIC", L"",
          WS_CHILD | SS_ENDELLIPSIS, 0, 0, 0, 0, hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblAppVersion, WM_SETFONT, (WPARAM)g.fontSmall, TRUE);

      g.lblRunningPill = CreateWindowExW(0, L"STATIC", L"",
          WS_CHILD | SS_OWNERDRAW, 0, 0, 0, 0, hwnd, nullptr, nullptr, nullptr);

      g.btnRestart = CreateWindowExW(0, L"BUTTON", L"打开",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW, 0, 0, 0, 0,
          hwnd, (HMENU)(INT_PTR)IDC_BTN_RESTART, nullptr, nullptr);
      AttachFluentHover(g.btnRestart);

      g.lblManageTitle = CreateWindowExW(0, L"STATIC", L"补丁管理",
          WS_CHILD, 0, 0, 0, 0, hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblManageTitle, WM_SETFONT, (WPARAM)g.fontBody, TRUE);

      g.lblPatchLog = CreateWindowExW(0, L"STATIC", L"",
          WS_CHILD | SS_NOTIFY | SS_ENDELLIPSIS, 0, 0, 0, 0, hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblPatchLog, WM_SETFONT, (WPARAM)g.fontSmall, TRUE);
      RegisterTooltip(g.lblPatchLog);

      g.btnPatchUpdate = CreateWindowExW(0, L"BUTTON", L"更新",
          WS_CHILD | WS_TABSTOP | BS_OWNERDRAW, 0, 0, 0, 0,
          hwnd, (HMENU)(INT_PTR)IDC_BTN_PATCH_UPDATE, nullptr, nullptr);
      AttachFluentHover(g.btnPatchUpdate);

      g.btnRollback = CreateWindowExW(0, L"BUTTON", L"回滚",
          WS_CHILD | WS_TABSTOP | BS_OWNERDRAW, 0, 0, 0, 0,
          hwnd, (HMENU)(INT_PTR)IDC_BTN_ROLLBACK, nullptr, nullptr);
      AttachFluentHover(g.btnRollback);

      g.btnUninstall = CreateWindowExW(0, L"BUTTON", L"卸载",
          WS_CHILD | WS_TABSTOP | BS_OWNERDRAW, 0, 0, 0, 0,
          hwnd, (HMENU)(INT_PTR)IDC_BTN_UNINSTALL, nullptr, nullptr);
      AttachFluentHover(g.btnUninstall);

      // 3. Settings Card controls
      g.chkAuto = CreateWindowExW(0, L"BUTTON", L"自动恢复补丁（开机自启）",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW, 0, 0, 0, 0,
          hwnd, (HMENU)(INT_PTR)IDC_CHK_AUTO, nullptr, nullptr);
      AttachFluentHover(g.chkAuto);

      // 4. Footer Bar controls
      g.lblManagerVersion = CreateWindowExW(0, L"STATIC", kManagerVersionLabel,
          WS_CHILD | WS_VISIBLE, 0, 0, 0, 0, hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblManagerVersion, WM_SETFONT, (WPARAM)g.fontBold, TRUE);

      g.lblClientStatus = CreateWindowExW(0, L"STATIC", L"",
          WS_CHILD | SS_NOTIFY | SS_ENDELLIPSIS, 0, 0, 0, 0, hwnd, nullptr, nullptr, nullptr);
      SendMessageW(g.lblClientStatus, WM_SETFONT, (WPARAM)g.fontSmall, TRUE);
      RegisterTooltip(g.lblClientStatus);

      g.btnClientUpdate = CreateWindowExW(0, L"BUTTON", L"检查更新",
          WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW, 0, 0, 0, 0,
          hwnd, (HMENU)(INT_PTR)IDC_BTN_CLIENT_UPDATE, nullptr, nullptr);
      AttachFluentHover(g.btnClientUpdate);

      ChangeWindowMessageFilterEx(hwnd, WM_TRAY, MSGFLT_ALLOW, nullptr);
      if (g.taskbarCreated) ChangeWindowMessageFilterEx(hwnd, g.taskbarCreated, MSGFLT_ALLOW, nullptr);
      g.trayMenuOwner = CreateWindowExW(WS_EX_TOOLWINDOW, L"STATIC", L"", WS_POPUP,
          0, 0, 0, 0, nullptr, nullptr, GetModuleHandleW(nullptr), nullptr);
      HMENU systemMenu = GetSystemMenu(hwnd, FALSE);
      AppendMenuW(systemMenu, MF_SEPARATOR, 0, nullptr);
      AppendMenuW(systemMenu, MF_STRING, SC_EXIT_GRAVMATE, L"退出 GravMate");
      AddTrayIcon();

      UpdateControls();
      SetTimer(hwnd, TIMER_POLL_RUNNING, 5000, nullptr);
      SetTimer(hwnd, TIMER_AUTO_CLIENT_UPDATE, 12000, nullptr);
      DispatchAction(ActionKind::RefreshStatus);
      return 0;
    }

    case WM_TIMER: {
      if (wParam == TIMER_POLL_RUNNING) {
        if (g.appDetected && !IsLocked()) {
          bool running = IsAntigravityRunning();
          std::wstring stamp = PayloadFilesStamp();
          if (running != g.appRunning) {
            g.appRunning = running;
            g.payloadStamp = stamp;
            UpdateControls();
            DispatchAction(ActionKind::SilentRefresh);
          } else if (stamp != g.payloadStamp) {
            g.payloadStamp = stamp;
            DispatchAction(ActionKind::SilentRefresh);
          }
        }
        return 0;
      }
      if (wParam == TIMER_CLEAR_PATCH_LOG) {
        KillTimer(hwnd, TIMER_CLEAR_PATCH_LOG);
        if (!IsPayloadBusy()) {
          g.patchLogText.clear();
          g.patchLogTooltip.clear();
          UpdateControls();
        }
        return 0;
      }
      if (wParam == TIMER_CLEAR_CLIENT_STATUS) {
        KillTimer(hwnd, TIMER_CLEAR_CLIENT_STATUS);
        if (!g.checkingClientUpdate && g.availableClientUrl.empty()) {
          g.clientUpdateCheckFailed = false;
          g.clientStatusText.clear();
          g.clientStatusTooltip.clear();
          UpdateControls();
        }
        return 0;
      }
      if (wParam == TIMER_AUTO_CLIENT_UPDATE) {
        SetTimer(hwnd, TIMER_AUTO_CLIENT_UPDATE, 12u * 60u * 60u * 1000u, nullptr);
        DispatchAction(ActionKind::SilentCheckClientUpdate);
        return 0;
      }
      break;
    }

    case WM_DRAWITEM: {
      const auto* dis = reinterpret_cast<const DRAWITEMSTRUCT*>(lParam);
      if (!dis) break;
      if (dis->hwndItem == g.lblRunningPill) {
        DrawRunningPill(*dis);
        return TRUE;
      }
      if (dis->CtlType != ODT_BUTTON) break;
      if (dis->hwndItem == g.chkAuto) {
        DrawFluentToggleRow(dis, g.autostartInstalled);
        return TRUE;
      }
      bool isCtaPrimary = (dis->hwndItem == g.btnCta && g.ctaMode != CtaMode::BrowseApp);
      bool isClientPrimary = (dis->hwndItem == g.btnClientUpdate && !g.availableClientUrl.empty());
      bool isPrimary = isCtaPrimary || isClientPrimary;
      bool isSmall = (dis->hwndItem != g.btnCta);
      bool isDestructive = (dis->hwndItem == g.btnUninstall);
      HBRUSH parentBrush = (dis->hwndItem == g.btnClientUpdate) ? g.brushFooter : g.brushCard;
      DrawFluentButton(dis, isPrimary, isSmall, isDestructive, parentBrush);
      return TRUE;
    }

    case WM_ERASEBKGND:
      return 1;

    case WM_PAINT: {
      PAINTSTRUCT ps{};
      HDC hdc = BeginPaint(hwnd, &ps);
      RECT rc{};
      GetClientRect(hwnd, &rc);
      int cw = rc.right - rc.left;
      int ch = rc.bottom - rc.top;
      if (cw <= 0 || ch <= 0) {
        EndPaint(hwnd, &ps);
        return 0;
      }

      HDC memDc = CreateCompatibleDC(hdc);
      HBITMAP memBmp = CreateCompatibleBitmap(hdc, cw, ch);
      HGDIOBJ oldBmp = SelectObject(memDc, memBmp);

      FillRect(memDc, &rc, g.brushBg);

      // Footer background
      RECT footerRc{0, S(g.layout.footerDividerY + 1), rc.right, rc.bottom};
      FillRect(memDc, &footerRc, g.brushFooter);

      {
        Gdiplus::Graphics gfx(memDc);
        gfx.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
        gfx.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);

        Gdiplus::SolidBrush cardBrush(Gdiplus::Color(255, 251, 251, 251));
        Gdiplus::Pen cardPen(Gdiplus::Color(255, 229, 229, 232), 1.0f);
        Gdiplus::Pen sepPen(Gdiplus::Color(255, 236, 236, 239), 1.0f);
        float cardR = static_cast<float>(S(10));

        // 1. Hero Card
        Gdiplus::GraphicsPath heroPath;
        AddRoundRectPath(heroPath, static_cast<float>(S(kCardLeft)), static_cast<float>(S(g.layout.heroTop)),
                         static_cast<float>(S(kCardWidth)), static_cast<float>(S(g.layout.heroHeight)), cardR);
        gfx.FillPath(&cardBrush, &heroPath);
        gfx.DrawPath(&cardPen, &heroPath);
        if (g.layout.showCta) {
          gfx.DrawLine(&sepPen, static_cast<float>(S(kCardLeft + 14)), static_cast<float>(S(g.layout.heroSepY)),
                       static_cast<float>(S(kCardLeft + kCardWidth - 14)), static_cast<float>(S(g.layout.heroSepY)));
        }

        // Hero status vector icon on right
        float badgeCx = static_cast<float>(S(kCardLeft + kCardWidth - 14 - 11));
        float badgeCy = static_cast<float>(S(g.layout.heroTop + kHeroHeaderHeight / 2));
        DrawHeroStatusBadge(gfx, badgeCx, badgeCy, static_cast<float>(S(10)));

        // 2. Operations Card
        Gdiplus::GraphicsPath opsPath;
        AddRoundRectPath(opsPath, static_cast<float>(S(kCardLeft)), static_cast<float>(S(g.layout.opsTop)),
                         static_cast<float>(S(kCardWidth)), static_cast<float>(S(g.layout.opsHeight)), cardR);
        gfx.FillPath(&cardBrush, &opsPath);
        gfx.DrawPath(&cardPen, &opsPath);
        if (g.layout.showManageRow) {
          gfx.DrawLine(&sepPen, static_cast<float>(S(kCardLeft + 14)), static_cast<float>(S(g.layout.opsSepY)),
                       static_cast<float>(S(kCardLeft + kCardWidth - 14)), static_cast<float>(S(g.layout.opsSepY)));
        }

        // 3. Settings Card
        Gdiplus::GraphicsPath settingsPath;
        AddRoundRectPath(settingsPath, static_cast<float>(S(kCardLeft)), static_cast<float>(S(g.layout.settingsTop)),
                         static_cast<float>(S(kCardWidth)), static_cast<float>(S(g.layout.settingsHeight)), cardR);
        gfx.FillPath(&cardBrush, &settingsPath);
        gfx.DrawPath(&cardPen, &settingsPath);

        // 4. Footer divider
        gfx.DrawLine(&sepPen, 0.0f, static_cast<float>(S(g.layout.footerDividerY)),
                     static_cast<float>(rc.right), static_cast<float>(S(g.layout.footerDividerY)));
      }

      if (g.appIcon) {
        DrawIconEx(memDc, S(kCardLeft + 14), S(g.layout.heroTop + 15), g.appIcon, S(38), S(38), 0, nullptr, DI_NORMAL);
      }

      BitBlt(hdc, 0, 0, cw, ch, memDc, 0, 0, SRCCOPY);
      SelectObject(memDc, oldBmp);
      DeleteObject(memBmp);
      DeleteDC(memDc);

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
      if (ctrl == g.lblSubtitle) {
        SetTextColor(hdc, g.subtitleColor);
        return reinterpret_cast<INT_PTR>(g.brushCard);
      }
      if (ctrl == g.lblAppTitle || ctrl == g.lblManageTitle) {
        SetTextColor(hdc, RGB(27, 27, 27));
        return reinterpret_cast<INT_PTR>(g.brushCard);
      }
      if (ctrl == g.lblAppVersion) {
        SetTextColor(hdc, RGB(113, 113, 122));
        return reinterpret_cast<INT_PTR>(g.brushCard);
      }
      if (ctrl == g.lblPatchLog) {
        SetTextColor(hdc, g.patchLogColor);
        return reinterpret_cast<INT_PTR>(g.brushCard);
      }
      if (ctrl == g.lblManagerVersion) {
        SetTextColor(hdc, RGB(96, 96, 102));
        return reinterpret_cast<INT_PTR>(g.brushFooter);
      }
      if (ctrl == g.lblClientStatus) {
        SetTextColor(hdc, g.clientStatusColor);
        return reinterpret_cast<INT_PTR>(g.brushFooter);
      }
      SetTextColor(hdc, RGB(27, 27, 27));
      return reinterpret_cast<INT_PTR>(g.brushBg);
    }

    case WM_NOTIFY: {
      auto* notification = reinterpret_cast<NMHDR*>(lParam);
      if (notification && notification->code == TTN_GETDISPINFOW) {
        auto* tip = reinterpret_cast<NMTTDISPINFOW*>(lParam);
        if (notification->idFrom == reinterpret_cast<UINT_PTR>(g.lblSubtitle)) {
          tip->lpszText = g.subtitleTooltip.data();
          return 0;
        }
        if (notification->idFrom == reinterpret_cast<UINT_PTR>(g.lblPatchLog)) {
          tip->lpszText = g.patchLogTooltip.data();
          return 0;
        }
        if (notification->idFrom == reinterpret_cast<UINT_PTR>(g.lblClientStatus)) {
          tip->lpszText = g.clientStatusTooltip.data();
          return 0;
        }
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
      ClearTransientStatuses();
      ShowWindow(hwnd, (g.trayAdded || AddTrayIcon()) ? SW_HIDE : SW_MINIMIZE);
      return 0;

    case WM_SHOW_PANEL:
      ShowPanel();
      return 0;

    case WM_TRAY: {
      UINT iconId = g.trayVersion4 ? HIWORD(lParam) : static_cast<UINT>(wParam);
      if (iconId != TRAY_ICON_ID) return 0;
      UINT event = LOWORD(lParam);
      if (event == NIN_SELECT || event == NIN_KEYSELECT || event == WM_CONTEXTMENU ||
          (!g.trayVersion4 && (event == WM_LBUTTONUP || event == WM_RBUTTONUP))) {
        POINT point{GET_X_LPARAM(wParam), GET_Y_LPARAM(wParam)};
        if (!g.trayVersion4 || (point.x == -1 && point.y == -1)) GetCursorPos(&point);
        ShowTrayMenu(point);
      }
      return 0;
    }

    case WM_PATCH_PROGRESS: {
      auto* text = reinterpret_cast<std::wstring*>(lParam);
      if (text) {
        if (g.checkingPatchUpdate && g.patchLogText != *text) {
          SetPatchLog(*text, Tone::Info);
          SetWindowTextW(g.lblPatchLog, g.patchLogText.c_str());
          InvalidateRect(g.lblPatchLog, nullptr, TRUE);
        }
        delete text;
      }
      return 0;
    }

    case WM_HELPER_DONE: {
      auto* res = reinterpret_cast<HelperResult*>(lParam);
      if (res) {
        ApplyHelperResult(*res);
        delete res;
      }
      return 0;
    }

    case WM_DESTROY: {
      KillTimer(hwnd, TIMER_POLL_RUNNING);
      KillTimer(hwnd, TIMER_CLEAR_PATCH_LOG);
      KillTimer(hwnd, TIMER_CLEAR_CLIENT_STATUS);
      KillTimer(hwnd, TIMER_AUTO_CLIENT_UPDATE);
      if (g.trayAdded) {
        auto icon = TrayIconData();
        Shell_NotifyIconW(NIM_DELETE, &icon);
      }
      if (g.trayMenuOwner) {
        DestroyWindow(g.trayMenuOwner);
        g.trayMenuOwner = nullptr;
      }
      if (g.fontTitle) DeleteObject(g.fontTitle);
      if (g.fontBold) DeleteObject(g.fontBold);
      if (g.fontBody) DeleteObject(g.fontBody);
      if (g.fontSmall) DeleteObject(g.fontSmall);
      if (g.fontPill) DeleteObject(g.fontPill);
      if (g.brushBg) DeleteObject(g.brushBg);
      if (g.brushCard) DeleteObject(g.brushCard);
      if (g.brushFooter) DeleteObject(g.brushFooter);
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
  g.elevated = elevation.TokenIsElevated != 0;
  // Keep the elevated launch available for installs under Program Files.
  const wchar_t* windowClass = elevation.TokenIsElevated
      ? L"GravMateDesktopWindowElevated" : L"GravMateDesktopWindow";
  if (HWND existing = FindWindowW(windowClass, nullptr)) {
    DWORD processId = 0;
    GetWindowThreadProcessId(existing, &processId);
    AllowSetForegroundWindow(processId);
    if (PostMessageW(existing, WM_SHOW_PANEL, 0, 0)) return 0;
  }

  int argc = 0;
  if (auto argv = CommandLineToArgvW(GetCommandLineW(), &argc)) {
    if (argc == 3 && std::wstring(argv[1]) == L"--app-dir") {
      DWORD attrs = GetFileAttributesW(argv[2]);
      if (attrs != INVALID_FILE_ATTRIBUTES && (attrs & FILE_ATTRIBUTE_DIRECTORY)) g.customAppPath = argv[2];
    }
    LocalFree(argv);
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

  DWORD style = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_CLIPCHILDREN;
  RECT wr{0, 0, MulDiv(kClientWidth, dpi, 96), MulDiv(242, dpi, 96)};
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
