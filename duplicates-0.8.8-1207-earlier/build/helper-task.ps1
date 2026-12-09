# Creates the REDLINE privileged helper task. Run by the installer, once, while it already holds elevation.
#
# The task is on demand only: no triggers, so it exists and never fires by itself. Highest run level for the
# installing user, interactive token, so the app can start it with schtasks /run and get no UAC prompt - the
# elevation was granted here, at install, not per use.
#
# That makes one thing critical: the task starts $Exe elevated, so anyone who can change $Exe - or a file it loads, or a
# folder above it - gets elevation without a prompt. Before 0.8.8 the app lived in the user's own profile, which any program
# of that user can write. The task is therefore only registered for a location that only administrators can modify
# (Program Files by default); any other location is refused, the reason is recorded, and any task left by an earlier
# install is removed. See Test-Location below.
#
# It also writes the app path the helper trusts. That path has to come from here and not from the running process, and it
# has to be stored where a standard user cannot replace it, so the configuration folder is created with an
# administrators-and-SYSTEM-only ACL (a folder a standard user created beforehand is wiped first).
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  # Defaults to whoever is running this, which for the installer is the installing user.
  [string]$User = '',
  # Only for testing the script outside a packaged app: an installed REDLINE.exe knows its own app, a bare
  # electron.exe needs the folder. Empty in the installer, where the action is just the exe and the flag.
  [string]$AppPath = '',
  # Tests only. A bare electron.exe in a checkout is not an install location and cannot pass Test-Location. The installer
  # never passes this; a person who runs the script by hand with it already holds elevation and could do anything anyway.
  [switch]$SkipLocationCheck
)
$ErrorActionPreference = 'Stop'
if (-not $User) { $User = "$env:USERDOMAIN\$env:USERNAME" }
$dir = Join-Path $env:ProgramData 'REDLINE'

# ---- who may own or write what the elevated task runs ----------------------------------------------------------------
$sidType = [System.Security.Principal.SecurityIdentifier]
# SYSTEM, Administrators, TrustedInstaller: the only owners that cannot be a standard user.
$trustedOwners = @('S-1-5-18', 'S-1-5-32-544', 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
# Everyone, Authenticated Users, BUILTIN\Users, plus the installing user by name (the account a malicious program runs as).
$untrusted = @('S-1-1-0', 'S-1-5-11', 'S-1-5-32-545')
try { $untrusted += (New-Object System.Security.Principal.NTAccount($User)).Translate($sidType).Value } catch { }
# WriteData | AppendData | DeleteSubdirectoriesAndFiles | Delete | ChangePermissions | TakeOwnership: change, add to or replace
# what is inside. For a folder ABOVE the app the question is only whether the app's folder can be renamed or replaced, which
# needs the last four (creating a sibling is harmless, and every drive root lets users do that).
$maskInside = 2 + 4 + 64 + 65536 + 262144 + 524288
$maskAbove = 64 + 65536 + 262144 + 524288

function Find-Weakness([string]$Path, [int]$Mask) {
  $acl = Get-Acl -LiteralPath $Path
  $owner = $acl.GetOwner($sidType).Value
  if ($trustedOwners -notcontains $owner -and $untrusted -contains $owner) { return "${Path}: owned by $owner" }
  if ($trustedOwners -notcontains $owner) { return "${Path}: owned by an account that is not SYSTEM or Administrators ($owner)" }
  foreach ($r in $acl.GetAccessRules($true, $true, $sidType)) {
    if ($r.AccessControlType -ne 'Allow') { continue }
    # an entry that only applies to what is created inside does not apply to this object
    if (([int]$r.PropagationFlags -band [int][System.Security.AccessControl.PropagationFlags]::InheritOnly) -ne 0) { continue }
    if ($untrusted -notcontains $r.IdentityReference.Value) { continue }
    if (([int]$r.FileSystemRights -band $Mask) -ne 0) { return "${Path}: $($r.IdentityReference.Value) has $($r.FileSystemRights)" }
  }
  return $null
}

# Returns $null when the install is safe to run elevated, otherwise the first reason it is not.
function Test-Location([string]$ExePath) {
  if (-not (Test-Path -LiteralPath $ExePath)) { return "${ExePath}: does not exist" }
  $appDir = Split-Path -Parent $ExePath
  # what the elevated process starts and loads: the exe, its folder, and resources\ (app.asar, the native addon, scripts)
  $inside = @($ExePath, $appDir)
  $res = Join-Path $appDir 'resources'
  if (Test-Path -LiteralPath $res) { $inside += $res; $inside += (Get-ChildItem -LiteralPath $res -Force | ForEach-Object { $_.FullName }) }
  foreach ($p in $inside) { $w = Find-Weakness $p $maskInside; if ($w) { return $w } }
  # a folder above that a standard user can rename or replace would swap the whole install
  $up = Split-Path -Parent $appDir
  while ($up) { $w = Find-Weakness $up $maskAbove; if ($w) { return $w }; $up = Split-Path -Parent $up }
  return $null
}

function Reset-ConfigFolder {
  # A folder that a standard user created or can change before the install cannot be trusted with anything in it
  # (they own it, so they could replace helper.json later, or plant a link where the helper writes its log): start over.
  if (Test-Path -LiteralPath $dir) { if (Find-Weakness $dir $maskInside) { Remove-Item -LiteralPath $dir -Recurse -Force } }
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
  # Administrators and SYSTEM full control, everyone else read-only, nothing inherited from ProgramData (which lets users
  # create files in subfolders). Well-known SIDs, because the account names are translated on non-English Windows.
  & icacls.exe $dir /inheritance:r | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "icacls /inheritance:r failed ($LASTEXITCODE)" }
  & icacls.exe $dir /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "icacls /grant failed ($LASTEXITCODE)" }
  & icacls.exe $dir /setowner '*S-1-5-32-544' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "icacls /setowner failed ($LASTEXITCODE)" }
}

$result = Join-Path $dir 'install-result.txt'
try {
  Reset-ConfigFolder

  if (-not $SkipLocationCheck) {
    $why = Test-Location $Exe
    if ($why) {
      # Fail closed. An older install may have left a task that points at a location anyone can write: it goes too.
      Unregister-ScheduledTask -TaskName 'REDLINE Helper' -Confirm:$false -ErrorAction SilentlyContinue
      $line = "refused: the helper is not registered because REDLINE is installed where a standard user can change it ($why). Install it in Program Files (the default) to enable GPU power limit and clock lock. Everything else works without the helper."
      Set-Content -Path $result -Value $line -Encoding UTF8
      Write-Output $line
      exit 0
    }
  }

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
