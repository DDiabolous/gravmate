import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { locateAntigravityApp } from './locator.ts';

const RESTART_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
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

    public static int RequestShutdown(int[] pids, long[] started) {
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
            return RmShutdown(session, 0, IntPtr.Zero);
        } finally {
            RmEndSession(session);
        }
    }
}
'@

    $pids = @()
    $started = @()
    foreach ($process in $running) {
      if ($process.HasExited) { continue }
      try { $start = $process.StartTime.ToFileTimeUtc() }
      catch { if ($process.HasExited) { continue }; throw }
      $pids += $process.Id
      $started += $start
    }
    if ($pids.Count -gt 0) {
      $result = [GravMateRestartManager]::RequestShutdown([int[]]$pids, [long[]]$started)
      if ($result -ne 0 -and @(Get-TargetProcesses).Count -gt 0) {
        throw "无法正常退出 Antigravity（Windows 错误 $result）。请保存工作并确认或退出应用后重试。"
      }
    }

    $wait = [System.Diagnostics.Stopwatch]::StartNew()
    while (@(Get-TargetProcesses).Count -gt 0) {
      if ($wait.Elapsed.TotalSeconds -ge 15) { throw '等待 Antigravity 退出超时。请保存工作并退出应用后重试。' }
      Start-Sleep -Milliseconds 250
    }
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

export function restartAntigravityOnWindows(appPath?: string): { restarted: boolean } {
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
    const output = execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      encoding: 'utf8', windowsHide: true, timeout: 90_000, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GRAVMATE_RESTART_TARGET: resolvedExe, GRAVMATE_RESTART_MUTEX: `Local\\GravMateRestart-${restartKey}` },
    }).trim();
    if (output !== 'restarted' && output !== 'opened') throw new Error('未收到 Antigravity 启动确认。');
    return { restarted: output === 'restarted' };
  } catch (error) {
    const result = error as Error & { stderr?: string; code?: string };
    if (result.code === 'ETIMEDOUT') throw new Error('重启 Antigravity 超时，请检查应用是否仍在运行。');
    throw new Error(result.stderr?.trim() || result.message);
  }
}
