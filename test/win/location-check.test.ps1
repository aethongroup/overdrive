# Tests the install-location check in build/helper-task.ps1 (Find-Weakness / Test-Location) without Windows: the real
# functions are cut out of the script and run against fake ACL objects, on a temporary folder tree. Windows ACL APIs do not
# exist on Linux, so Get-Acl is replaced; everything else (owner test, inherit-only entries, the walk up the parents) is the
# production code. Run: pwsh test/win/location-check.test.ps1
$ErrorActionPreference = 'Stop'
$src = Get-Content -Raw (Join-Path $PSScriptRoot '../../build/helper-task.ps1')
$a = $src.IndexOf('# ---- who may own or write what the elevated task runs')
$b = $src.IndexOf('function Reset-ConfigFolder')
if ($a -lt 0 -or $b -lt $a) { throw 'could not find the location-check section in helper-task.ps1' }
$User = 'NOBODY\nobody'   # cannot be translated to a SID off Windows; the test adds the user's SID by hand below
Invoke-Expression $src.Substring($a, $b - $a)
$userSid = 'S-1-5-21-1000-2000-3000-1001'
$untrusted += $userSid

$ADMIN = 'S-1-5-32-544'; $SYSTEM = 'S-1-5-18'; $USERS = 'S-1-5-32-545'; $AUTH = 'S-1-5-11'
$RX = 131241; $MODIFY = 197055; $FULL = 2032127; $APPEND = 4; $DELCHILD = 64
$INHERIT_ONLY = 2; $NONE = 0

function Rule($sid, $rights, $prop = 0, $type = 'Allow') { [pscustomobject]@{ IdentityReference = [pscustomobject]@{ Value = $sid }; FileSystemRights = $rights; PropagationFlags = $prop; AccessControlType = $type } }
function Acl($owner, $rules) {
  $o = [pscustomobject]@{ Owner = $owner; Rules = $rules }
  $o | Add-Member -MemberType ScriptMethod -Name GetOwner -Value { param($t) [pscustomobject]@{ Value = $this.Owner } }
  $o | Add-Member -MemberType ScriptMethod -Name GetAccessRules -Value { param($x, $y, $t) $this.Rules }
  $o
}
$good = { Acl $ADMIN @((Rule $SYSTEM $FULL), (Rule $ADMIN $FULL), (Rule $USERS $RX)) }
$script:overrides = @{}
function Get-Acl { param([string]$LiteralPath) if ($script:overrides.ContainsKey($LiteralPath)) { return $script:overrides[$LiteralPath] } & $good }

$root = Join-Path ([System.IO.Path]::GetTempPath()) ('redline-loc-' + [guid]::NewGuid().ToString('N'))
$app = Join-Path $root 'Program Files/REDLINE'
New-Item -ItemType Directory -Force -Path (Join-Path $app 'resources') | Out-Null
$exe = Join-Path $app 'REDLINE.exe'; Set-Content $exe 'x'
$asar = Join-Path $app 'resources/app.asar'; Set-Content $asar 'x'
$fail = 0
function Check($name, $expectBad, $why) {
  $bad = [bool]$why
  if ($bad -eq $expectBad) { "ok   $name" } else { "FAIL $name (got: $why)"; $script:fail++ }
}
try {
  Check 'stock Program Files layout is accepted' $false (Test-Location $exe)

  $script:overrides = @{ $app = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $USERS $MODIFY))) }
  Check 'Users can modify the app folder: refused' $true (Test-Location $exe)

  $script:overrides = @{ $app = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $USERS $RX), (Rule $AUTH $MODIFY $INHERIT_ONLY))) }
  Check 'an entry that only applies to children is ignored' $false (Test-Location $exe)

  $script:overrides = @{ $exe = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $AUTH $MODIFY))) }
  Check 'Authenticated Users can modify the exe: refused' $true (Test-Location $exe)

  $script:overrides = @{ $app = (Acl $userSid @((Rule $ADMIN $FULL))) }
  Check 'the app folder is owned by a standard user: refused' $true (Test-Location $exe)

  $script:overrides = @{ $app = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $userSid $FULL))) }
  Check 'the installing user has full control: refused' $true (Test-Location $exe)

  $script:overrides = @{ $asar = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $USERS $MODIFY))) }
  Check 'app.asar (the code the elevated process runs) is writable: refused' $true (Test-Location $exe)

  $script:overrides = @{ (Join-Path $app 'resources') = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $USERS ($RX -bor 2)))) }
  Check 'Users can add files to resources: refused' $true (Test-Location $exe)

  $parent = Split-Path -Parent $app
  $script:overrides = @{ $parent = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $USERS ($RX -bor $DELCHILD)))) }
  Check 'Users can delete/rename inside the parent folder: refused' $true (Test-Location $exe)

  $script:overrides = @{ $parent = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $USERS ($RX -bor $APPEND)))) }
  Check 'Users can only create sibling folders in the parent (like a drive root): accepted' $false (Test-Location $exe)

  $script:overrides = @{ $app = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $USERS $MODIFY 0 'Deny'))) }
  Check 'a Deny entry is not read as a grant' $false (Test-Location $exe)

  $script:overrides = @{}
  Check 'a missing exe is refused' $true (Test-Location (Join-Path $app 'nope.exe'))

  # The case that is not in their file: the app folder is clean and so is its parent, and a standard user can still write
  # something further up. Renaming one folder higher swaps the whole tree, so the walk has to keep going.
  $script:overrides = @{ $root = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $USERS $MODIFY))) }
  Check 'a folder two levels above the app is writable: refused' $true (Test-Location $exe)
  $script:overrides = @{ $root = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $USERS ($RX -bor $DELCHILD)))) }
  Check 'a folder two levels above the app allows delete-child: refused' $true (Test-Location $exe)
  $script:overrides = @{ $root = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $USERS $RX))) }
  Check 'every level above the app is read-only for users: accepted' $false (Test-Location $exe)

  # the configuration folder: one a standard user created is detected so it can be wiped
  $script:overrides = @{ 'C:\ProgramData\REDLINE' = (Acl $userSid @((Rule $userSid $FULL))) }
  Check 'a config folder owned by a standard user is detected' $true (Find-Weakness 'C:\ProgramData\REDLINE' $maskInside)
  $script:overrides = @{ 'C:\ProgramData\REDLINE' = (Acl $ADMIN @((Rule $SYSTEM $FULL), (Rule $ADMIN $FULL), (Rule $USERS $RX))) }
  Check 'the hardened config folder (admins + SYSTEM full, users read) is accepted' $false (Find-Weakness 'C:\ProgramData\REDLINE' $maskInside)
  $script:overrides = @{ 'C:\ProgramData\REDLINE' = (Acl $ADMIN @((Rule $ADMIN $FULL), (Rule $USERS ($RX -bor 2 -bor 4)))) }
  Check 'the stock ProgramData subfolder (users may create files) is detected' $true (Find-Weakness 'C:\ProgramData\REDLINE' $maskInside)
} finally { Remove-Item -Recurse -Force $root -ErrorAction SilentlyContinue }
if ($fail) { "LOCATION CHECK FAIL ($fail)"; exit 1 }
'LOCATION CHECK PASS'
