# Creates the REDLINE privileged helper task. Run by the installer, once, while it already holds elevation.
#
# The task is on demand only: no triggers, so it exists and never fires by itself. Highest run level for the
# installing user, interactive token, so the app can start it with schtasks /run and get no UAC prompt - the
# elevation was granted here, at install, not per use.
#
# It also writes the app path the helper trusts. That path has to come from here and not from the running process:
# the install folder is writable by the user (so the app can update itself), which means a path taken from a process
# in that folder could be a replaced executable.
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  # Defaults to whoever is running this, which for the installer is the installing user.
  [string]$User = '',
  # Only for testing the script outside a packaged app: an installed REDLINE.exe knows its own app, a bare
  # electron.exe needs the folder. Empty in the installer, where the action is just the exe and the flag.
  [string]$AppPath = ''
)
$ErrorActionPreference = 'Stop'
if (-not $User) { $User = "$env:USERDOMAIN\$env:USERNAME" }
$dir = Join-Path $env:ProgramData 'REDLINE'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$result = Join-Path $dir 'install-result.txt'
try {
  $json = '{"appPath":"' + $Exe.Replace('\', '\\') + '"}'
  # No BOM: a JSON reader that does not expect one fails on it, and Windows PowerShell 5.1 adds one to -Encoding UTF8.
  [System.IO.File]::WriteAllText((Join-Path $dir 'helper.json'), $json, (New-Object System.Text.UTF8Encoding($false)))

  # A task starts in the system folder, not in the folder it was registered from, so a relative app path would
  # point at nothing. Resolve it here rather than trusting the caller.
  if ($AppPath) { $AppPath = (Resolve-Path -Path $AppPath -ErrorAction Stop).Path }
  $arguments = if ($AppPath) { '"' + $AppPath + '" --redline-helper' } else { '--redline-helper' }
  $action = New-ScheduledTaskAction -Execute $Exe -Argument $arguments
  $principal = New-ScheduledTaskPrincipal -UserId $User -RunLevel Highest -LogonType Interactive
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
  Register-ScheduledTask -TaskName 'REDLINE Helper' -Action $action -Principal $principal -Settings $settings -Force | Out-Null

  # Per-game FPS: since 0.8.7 the app runs as the signed-in user, and PresentMon can only read frame events for an
  # administrator or a member of "Performance Log Users". This script already holds elevation, so the installing user is
  # added to that group here (it takes effect at the next sign-in). The group is addressed by its well-known SID, S-1-5-32-559,
  # because its name is translated on non-English Windows. A failure is recorded and never fails the install: the helper
  # and every other feature work without it, only per-game FPS needs it.
  $perf = 'perf-log-users=skipped'
  try {
    Add-LocalGroupMember -SID 'S-1-5-32-559' -Member $User -ErrorAction Stop
    $perf = 'perf-log-users=added'
  } catch {
    if ($_.FullyQualifiedErrorId -match 'MemberExists') { $perf = 'perf-log-users=already-member' }
    else { $perf = 'perf-log-users=failed(' + $_.Exception.Message + ')' }
  }

  $task = Get-ScheduledTask -TaskName 'REDLINE Helper'
  $line = "registered runLevel=$($task.Principal.RunLevel) triggers=$($task.Triggers.Count) user=$($task.Principal.UserId) exe=$Exe $perf"
  Set-Content -Path $result -Value $line -Encoding UTF8
  Write-Output $line
} catch {
  Set-Content -Path $result -Value ('failed: ' + $_.Exception.Message) -Encoding UTF8 -ErrorAction SilentlyContinue
  Write-Error ('could not register the REDLINE helper task: ' + $_.Exception.Message)
  exit 1
}
