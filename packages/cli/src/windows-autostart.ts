import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getGravMateHomeDir } from './paths.ts';

const TASK_NAME = 'GravMateWatch';
const LEGACY_TASK_NAME = 'HandsomeAntigravityWatch';
const RUN_KEY = 'Software\\Microsoft\\Windows\\CurrentVersion\\Run';

const TASK_LOOKUP = String.raw`
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $taskName = '${TASK_NAME}-' + $identity.User.Value
  function Get-GravMateTasks {
    Get-ScheduledTask | Where-Object {
      $_.TaskPath -eq '\' -and (
        $_.TaskName -eq $taskName -or
        ($_.TaskName -in '${TASK_NAME}', '${LEGACY_TASK_NAME}' -and
          $_.Principal.UserId -in $identity.Name, $identity.User.Value, $env:USERNAME)
      )
    }
  }
`;

function runPowerShell(script: string): string {
  const encoded = Buffer.from("$ErrorActionPreference = 'Stop'\n" + script, 'utf16le').toString('base64');
  return execFileSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded,
  ], { encoding: 'utf8', windowsHide: true }).trim();
}

function psString(value: string): string {
  return "'" + value.replaceAll("'", "''") + "'";
}

function vbsString(value: string): string {
  return '"' + value.replaceAll('"', '""') + '"';
}

function quoteWindowsArg(value: string): string {
  return '"' + value.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/, '$&$&') + '"';
}

function watcherScriptPath(): string {
  return path.resolve(getGravMateHomeDir(), 'autostart-watch.vbs');
}

export function isWindowsProgramFilesPath(file: string, env = process.env): boolean {
  return [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432].some((root) => {
    if (!root) return false;
    const relative = path.win32.relative(root, file);
    return relative === '' || (
      relative !== '..' && !relative.startsWith('..\\') && !path.win32.isAbsolute(relative)
    );
  });
}

export function installWindowsAutostart(nodePath: string, watchArgs: string[]): string {
  if ([nodePath, ...watchArgs].some((arg) => /[\r\n]/.test(arg))) {
    throw new Error('Windows 自动恢复参数不能包含换行。');
  }
  uninstallWindowsAutostart();
  const scriptPath = watcherScriptPath();
  fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
  const command = [nodePath, ...watchArgs].map(quoteWindowsArg).join(' ');
  const script = [
    'Set sh = CreateObject("WScript.Shell")',
    'Set env = sh.Environment("Process")',
    `env("GRAVMATE_HOME_DIR") = ${vbsString(path.resolve(getGravMateHomeDir()))}`,
    ...(process.env.HA_HOME_DIR ? [`env("HA_HOME_DIR") = ${vbsString(path.resolve(process.env.HA_HOME_DIR))}`] : []),
    `sh.Run ${vbsString(command)}, 0, True`,
    '',
  ].join('\r\n');
  fs.writeFileSync(scriptPath, '\uFEFF' + script, 'utf16le');

  try {
    return runPowerShell(TASK_LOOKUP + `
      $user = $identity.Name
      $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\\System32\\wscript.exe" -Argument ${psString('//B ' + quoteWindowsArg(scriptPath))}
      $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
      $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
      $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -Hidden
      Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
      Start-ScheduledTask -TaskName $taskName | Out-Null
      $taskName
    `);
  } catch (error) {
    try {
      uninstallWindowsAutostart();
    } catch (cleanupError) {
      throw new Error(`自动恢复安装失败，且清理未完成。\n${error}\n${cleanupError}`);
    }
    throw error;
  }
}

export function uninstallWindowsAutostart(): boolean {
  const result = runPowerShell(TASK_LOOKUP + String.raw`
    $removed = $false
    $scripts = @(${psString(watcherScriptPath())})
    $runKey = 'HKCU:\${RUN_KEY}'
    if (Test-Path -LiteralPath $runKey) {
      $command = (Get-ItemProperty -LiteralPath $runKey).'${TASK_NAME}'
      if ($command) {
        if ($command -match '^wscript\.exe //B "([^"]+)"$') { $scripts += $Matches[1] }
        Remove-ItemProperty -LiteralPath $runKey -Name '${TASK_NAME}'
        $removed = $true
      }
    }
    $tasks = Get-GravMateTasks
    foreach ($task in $tasks) {
      foreach ($action in $task.Actions) {
        if ($action.Execute -like '*\wscript.exe' -and $action.Arguments -match '^//B "([^"]+)"$') {
          $scripts += $Matches[1]
        }
      }
      $task | Disable-ScheduledTask | Out-Null
      $task | Stop-ScheduledTask | Out-Null
    }

    # Older versions detached the Node process. Stop it by its full watcher
    # command line and owner, before removing the script that identifies it.
    foreach ($script in ($scripts | Select-Object -Unique)) {
      if ([IO.Path]::GetFileName($script) -ne 'autostart-watch.vbs') { continue }
      if (![IO.File]::Exists($script)) { continue }
      $source = [IO.File]::ReadAllText($script)
      if ($source -match '(?m)^sh\.Run "(.*)", 0, (?:True|False)\r?$') {
        $command = $Matches[1].Replace('""', '"')
        if ($command -notmatch '^"[^"]+"\s+"[^"]+"\s+"?watch"?\s+.*--locale') { continue }
        # Node's previous direct launch omitted quotes around arguments without spaces.
        $tokens = [regex]::Matches($command, '"[^"]*"|[^\s"]+') | ForEach-Object {
          if ($_.Value -match '^"([^"\s]+)"$') {
            '(?:"' + [regex]::Escape($Matches[1]) + '"|' + [regex]::Escape($Matches[1]) + ')'
          } else { [regex]::Escape($_.Value) }
        }
        $watcher = '^' + ($tokens -join '\s+') + '\s*$'
        $launcher = '^.*?wscript\.exe"?\s+//B\s+"' + [regex]::Escape($script) + '"\s*$'
        foreach ($pattern in @($launcher, $watcher)) {
          $processes = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match $pattern }
          foreach ($process in $processes) {
            if ((Invoke-CimMethod -InputObject $process -MethodName GetOwnerSid -ErrorAction SilentlyContinue).Sid -ne $identity.User.Value) { continue }
            $running = Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
            if ($running) {
              $running | Stop-Process -Force
              $running | Wait-Process -Timeout 10
            }
          }
        }
        Remove-Item -LiteralPath $script -Force
        $removed = $true
      }
    }
    foreach ($task in $tasks) {
      $task | Unregister-ScheduledTask -Confirm:$false | Out-Null
      $removed = $true
    }
    if ($removed) { 'removed' }
  `);
  return result === 'removed';
}

export function getWindowsAutostartTarget(): string | undefined {
  const target = runPowerShell(TASK_LOOKUP + String.raw`
    $task = Get-GravMateTasks | Select-Object -First 1
    if ($task) { $task.TaskName; return }
    $key = 'HKCU:\${RUN_KEY}'
    if ((Test-Path -LiteralPath $key) -and (Get-ItemProperty -LiteralPath $key).'${TASK_NAME}') {
      'HKCU\${RUN_KEY}\${TASK_NAME}'
    }
  `);
  if (target) return target;
  const scriptPath = watcherScriptPath();
  return fs.existsSync(scriptPath) ? scriptPath : undefined;
}
