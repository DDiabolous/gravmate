import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { locateAntigravityApp } from './locator.ts';

const RESTART_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$exe = $env:GRAVMATE_RESTART_TARGET
$sessionId = (Get-Process -Id $PID).SessionId

function Get-TargetProcesses {
  Get-Process -Name Antigravity -ErrorAction SilentlyContinue | Where-Object {
    if ($_.SessionId -ne $sessionId -or $_.HasExited) { return $false }
    if (-not $_.Path) { throw '无法读取 Antigravity 进程路径，请检查进程权限后重试。' }
    return $_.Path -ieq $exe
  }
}

try {
  $mutex = [System.Threading.Mutex]::new($false, $env:GRAVMATE_RESTART_MUTEX)
  try { $locked = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $locked = $true }
  if (-not $locked) { throw '已有操作正在重启此 Antigravity。' }

  $running = @(Get-TargetProcesses)
  if ($running.Count -gt 0 -and $env:GRAVMATE_RESTART_REOPEN -eq 'open-only') {
    'already-open'
    return
  }
  if ($running.Count -gt 0) {
    Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class GravMateRestartManager {
    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessIdentity {
        public int Pid;
        public System.Runtime.InteropServices.ComTypes.FILETIME Started;
    }

    [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
    private static extern int RmStartSession(out uint session, int flags, StringBuilder key);
    [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
    private static extern int RmRegisterResources(uint session, uint files, IntPtr filenames,
        uint count, [In] ProcessIdentity[] processes, uint services, IntPtr serviceNames);
    [DllImport("rstrtmgr.dll")]
    private static extern int RmShutdown(uint session, uint flags, IntPtr callback);
    [DllImport("rstrtmgr.dll")]
    private static extern int RmEndSession(uint session);

    public static int RequestShutdown(int[] pids, long[] started, int flags) {
        var processes = new ProcessIdentity[pids.Length];
        for (int i = 0; i < pids.Length; i++) {
            processes[i].Pid = pids[i];
            processes[i].Started.dwLowDateTime = unchecked((int)started[i]);
            processes[i].Started.dwHighDateTime = (int)(started[i] >> 32);
        }

        uint session;
        int error = RmStartSession(out session, 0, new StringBuilder(33));
        if (error != 0) throw new Win32Exception(error);
        try {
            error = RmRegisterResources(session, 0, IntPtr.Zero, (uint)processes.Length,
                processes, 0, IntPtr.Zero);
            if (error != 0) throw new Win32Exception(error);
            return RmShutdown(session, (uint)flags, IntPtr.Zero);
        } finally {
            RmEndSession(session);
        }
    }
}
'@

    # 1. Try graceful window close first
    foreach ($process in $running) {
      if ($process.HasExited) { continue }
      try {
        if ($process.MainWindowHandle -ne [IntPtr]::Zero) {
          [void]$process.CloseMainWindow()
        }
      } catch {}
    }

    $graceWait = [System.Diagnostics.Stopwatch]::StartNew()
    while (@(Get-TargetProcesses).Count -gt 0 -and $graceWait.Elapsed.TotalSeconds -lt 4) {
      Start-Sleep -Milliseconds 200
    }

    # 2. If still running, try Restart Manager graceful then forced shutdown
    $stillRunning = @(Get-TargetProcesses)
    if ($stillRunning.Count -gt 0) {
      $pids = @()
      $started = @()
      foreach ($process in $stillRunning) {
        if ($process.HasExited) { continue }
        try { $start = $process.StartTime.ToFileTimeUtc() }
        catch { if ($process.HasExited) { continue }; continue }
        $pids += $process.Id
        $started += $start
      }
      if ($pids.Count -gt 0) {
        $result = [GravMateRestartManager]::RequestShutdown([int[]]$pids, [long[]]$started, 0)
        if ($result -ne 0 -and @(Get-TargetProcesses).Count -gt 0) {
          [void][GravMateRestartManager]::RequestShutdown([int[]]$pids, [long[]]$started, 1)
        }
      }
    }

    # 3. Final fallback: stop any remaining matching Antigravity processes
    $leftovers = @(Get-TargetProcesses)
    foreach ($process in $leftovers) {
      if ($process.HasExited) { continue }
      try { Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue } catch {}
    }

    $wait = [System.Diagnostics.Stopwatch]::StartNew()
    while (@(Get-TargetProcesses).Count -gt 0) {
      if ($wait.Elapsed.TotalSeconds -ge 15) { throw '等待 Antigravity 退出超时。请保存工作并退出应用后重试。' }
      Start-Sleep -Milliseconds 250
    }
    Start-Sleep -Milliseconds 500
  }

  if ($env:GRAVMATE_RESTART_REOPEN -eq '0') {
    if ($running.Count -gt 0) { 'stopped' } else { 'not-running' }
    return
  }

  if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Antigravity 安装已变更，请刷新安装状态后重试。' }
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = [Security.Principal.WindowsPrincipal]::new($identity)
  if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    # Use the desktop shell instead of starting Antigravity under the elevated helper.
    Start-Process -FilePath (Join-Path $env:SystemRoot 'explorer.exe') -ArgumentList ('"' + $exe + '"')
  } else {
    Start-Process -FilePath $exe -WorkingDirectory ([IO.Path]::GetDirectoryName($exe))
  }

  $wait = [System.Diagnostics.Stopwatch]::StartNew()
  while (@(Get-TargetProcesses).Count -eq 0) {
    if ($wait.Elapsed.TotalSeconds -ge 12) { throw '未检测到 Antigravity 启动。请检查安装目录，或从开始菜单打开应用。' }
    Start-Sleep -Milliseconds 250
  }
  if ($running.Count -gt 0) { 'restarted' } else { 'opened' }
} catch {
  [Console]::Error.WriteLine($_.Exception.GetBaseException().Message)
  exit 1
} finally {
  if ($locked) { $mutex.ReleaseMutex() }
  if ($mutex) { $mutex.Dispose() }
}
`;

function runWindowsLifecycleScript(appPath: string | undefined, reopen: boolean | 'open-only'): string {
  if (process.platform !== 'win32') {
    throw new Error('此重启命令目前仅支持 Windows。');
  }

  const { asarPath } = locateAntigravityApp(appPath);
  const exe = path.resolve(path.dirname(asarPath), '..', 'Antigravity.exe');
  if (!fs.statSync(exe, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`在安装目录中找不到 Antigravity.exe：${exe}`);
  }

  const resolvedExe = fs.realpathSync.native(exe);
  const restartKey = createHash('sha256').update(resolvedExe.toUpperCase()).digest('hex');
  const encoded = Buffer.from(RESTART_SCRIPT, 'utf16le').toString('base64');
  const systemDir = process.arch === 'ia32' && process.env.PROCESSOR_ARCHITEW6432 ? 'Sysnative' : 'System32';
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', systemDir, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    return execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      encoding: 'utf8', windowsHide: true, timeout: 90_000, stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GRAVMATE_RESTART_TARGET: resolvedExe,
        GRAVMATE_RESTART_MUTEX: `Local\\GravMateRestart-${restartKey}`,
        GRAVMATE_RESTART_REOPEN: reopen === 'open-only' ? reopen : reopen ? '1' : '0',
      },
    }).trim();
  } catch (error) {
    const result = error as Error & { stderr?: string; code?: string };
    if (result.code === 'ETIMEDOUT') throw new Error(reopen ? '重启 Antigravity 超时，请检查应用是否仍在运行。' : '退出 Antigravity 超时，请手动退出应用后重试。');
    const cleanedStderr = (result.stderr || '')
      .replace(/^#<\s*CLIXML\s*\r?\n?/gm, '')
      .replace(/<Objs[\s\S]*?<\/Objs>/g, '')
      .trim();
    throw new Error(cleanedStderr || result.message);
  }
}

export function stopAntigravityOnWindows(appPath?: string): { stopped: boolean } {
  const output = runWindowsLifecycleScript(appPath, false);
  if (output !== 'stopped' && output !== 'not-running') throw new Error('未收到 Antigravity 退出确认。');
  return { stopped: output === 'stopped' };
}

export function reopenAntigravityOnWindows(appPath: string): void {
  const output = runWindowsLifecycleScript(appPath, 'open-only');
  if (output !== 'opened' && output !== 'already-open') throw new Error('未收到 Antigravity 启动确认。');
}

export function restartAntigravityOnWindows(appPath?: string): { restarted: boolean } {
  const output = runWindowsLifecycleScript(appPath, true);
  if (output !== 'restarted' && output !== 'opened') throw new Error('未收到 Antigravity 启动确认。');
  return { restarted: output === 'restarted' };
}

const LAUNCH_AGE_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$exe = $env:GRAVMATE_RESTART_TARGET
$sessionId = (Get-Process -Id $PID).SessionId
$procs = @(Get-Process -Name Antigravity -ErrorAction SilentlyContinue | Where-Object {
  $_.SessionId -eq $sessionId -and -not $_.HasExited -and $_.Path -ieq $exe
})
if ($procs.Count -eq 0) { exit 0 }
$newest = $procs | Sort-Object StartTime -Descending | Select-Object -First 1
if ($newest -and $newest.StartTime) {
  [Math]::Max(0, [int][Math]::Floor(((Get-Date) - $newest.StartTime).TotalSeconds))
}
`;

export function getWindowsAntigravityLaunchAgeSeconds(appPath?: string): number | null {
  if (process.platform !== 'win32') return null;
  try {
    const { asarPath } = locateAntigravityApp(appPath);
    const exe = path.resolve(path.dirname(asarPath), '..', 'Antigravity.exe');
    if (!fs.statSync(exe, { throwIfNoEntry: false })?.isFile()) return null;
    const resolvedExe = fs.realpathSync.native(exe);
    const systemDir = process.arch === 'ia32' && process.env.PROCESSOR_ARCHITEW6432 ? 'Sysnative' : 'System32';
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', systemDir, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const encoded = Buffer.from(LAUNCH_AGE_SCRIPT, 'utf16le').toString('base64');
    const out = execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, GRAVMATE_RESTART_TARGET: resolvedExe },
    }).trim();
    if (!out) return null;
    const secs = Number(out);
    return Number.isFinite(secs) ? secs : null;
  } catch {
    return null;
  }
}
