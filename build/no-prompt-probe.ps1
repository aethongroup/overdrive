# Does a privileged action need a second elevation prompt?
#
# The claim: the installer elevates once, registers the helper task, and from then on the app starts the helper and uses
# it without the user seeing another UAC dialog. A prompt at install is expected; one at first use is not.
#
# The fact that decides it: a process with NO elevated token can start the task and get an answer on the pipe. If it
# can, nothing needed elevation, so nothing could have prompted. A prompt could not be answered by a non-interactive
# process, so a prompt in the path would show up here as a failure rather than passing quietly.
#
# The non-elevated process is produced the way Windows produces one for a normal app: a scheduled task at run level
# Limited, run by this user. That is a medium-integrity token without any prompt, and unlike runas /trustlevel it
# reports what happened. Integrity is read from the token's SID (S-1-16-8192 medium, 12288 high), which does not
# depend on the machine's display language.
param([switch]$Child, [string]$Out = 'out/no-prompt.txt')

function Level {
  $g = (whoami /groups 2>&1) -join "`n"
  if ($g -match 'S-1-16-16384') { return 'System (16384)' }
  if ($g -match 'S-1-16-12288') { return 'High (12288)' }
  if ($g -match 'S-1-16-8192') { return 'Medium (8192)' }
  if ($g -match 'S-1-16-4096') { return 'Low (4096)' }
  return 'unknown'
}

function W($s) {
  "$s" | Tee-Object -FilePath $Out -Append
}

if ($Child) {
  W "child integrity: $(Level)"
  W "child is elevated administrator: $(([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))"
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $r = & schtasks /run /tn 'REDLINE Helper' 2>&1
  W "schtasks: $($r -join ' | ')"
  W "schtasks exit: $LASTEXITCODE after $([int]$sw.Elapsed.TotalSeconds)s"
  $probe = Join-Path (Get-Location) 'out/pipe-probe.js'
  $pr = & node $probe 2>&1
  W "pipe: $($pr -join ' | ')"
  W "node exit: $LASTEXITCODE"
  exit 0
}

W "=== who this is ==="
W "user: $env:USERDOMAIN\$env:USERNAME  shell integrity: $(Level)"
$adm = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
W "shell is elevated administrator: $adm"

W "=== UAC policy, because 'no prompt appeared' means nothing if prompts are switched off ==="
$p = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' -ErrorAction SilentlyContinue
W "EnableLUA: $($p.EnableLUA)  ConsentPromptBehaviorAdmin: $($p.ConsentPromptBehaviorAdmin)  PromptOnSecureDesktop: $($p.PromptOnSecureDesktop)"
W "note: ConsentPromptBehaviorAdmin 0 means administrators are elevated WITHOUT a prompt, so on this machine a prompt could never appear even if one were required"

W "=== the task the installer registered ==="
$t = Get-ScheduledTask -TaskName 'REDLINE Helper' -ErrorAction SilentlyContinue
if (-not $t) { W 'FAIL: no helper task to test'; exit 1 }
W "runLevel: $($t.Principal.RunLevel)  user: $($t.Principal.UserId)  triggers: $($t.Triggers.Count)  state: $($t.State)"

# A minimal client for the pipe: the same protocol the app speaks, so this measures the app's own path.
@'
const net = require('net');
const PIPE = '\\\\.\\pipe\\redline-helper';
const s = net.connect(PIPE);
const timer = setTimeout(() => { console.log('RESULT timeout: nothing answered within 4000 ms'); process.exit(2); }, 4000);
s.on('connect', () => s.write(JSON.stringify({ op: 'setClockLock', mhz: [1500, 1800] }) + '\n'));
s.on('data', (d) => { clearTimeout(timer); console.log('RESULT ' + String(d).trim()); s.destroy(); process.exit(0); });
s.on('error', (e) => { clearTimeout(timer); console.log('RESULT error: ' + e.code + ' ' + e.message); process.exit(3); });
'@ | Out-File -FilePath 'out/pipe-probe.js' -Encoding utf8

W "=== a medium-integrity process tries the whole path ==="
$here = (Get-Location).Path
$childOut = Join-Path $here $Out
$probeName = 'REDLINE No-Prompt Probe'
Unregister-ScheduledTask -TaskName $probeName -Confirm:$false -ErrorAction SilentlyContinue
$act = New-ScheduledTaskAction -Execute "$env:SYSTEMROOT\System32\WindowsPowerShell\v1.0\powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$here\build\no-prompt-probe.ps1`" -Child -Out `"$childOut`"" -WorkingDirectory $here
# Limited run level: no elevation, so the token is medium integrity, which is what the app's own asInvoker process has.
$prn = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $probeName -Action $act -Principal $prn | Out-Null
$reg = Get-ScheduledTask -TaskName $probeName
W "probe task runLevel: $($reg.Principal.RunLevel) (Limited means no elevation)"
$null = & schtasks /run /tn $probeName 2>&1
Start-Sleep -Seconds 25
Unregister-ScheduledTask -TaskName $probeName -Confirm:$false -ErrorAction SilentlyContinue

W "=== what the helper itself recorded ==="
$log = Join-Path $env:ProgramData 'REDLINE\helper.log'
if (Test-Path $log) { Get-Content $log -Tail 4 | ForEach-Object { W "helper.log: $_" } } else { W 'helper.log: absent' }

$child = @(Get-Content $childOut | Select-String -Pattern 'child integrity|child is elevated|schtasks|pipe:|node exit')
W "=== what the medium-integrity process reported ==="
$child | ForEach-Object { W "$_" }
$medium = [bool]($child -match 'Medium \(8192\)')
$notAdmin = [bool]($child -match 'child is elevated administrator: False')
$started = [bool]($child -match 'schtasks exit: 0')
$answered = [bool]($child -match 'RESULT .*(no-driver|"ok":true|"ok" : true|limits)')
W "checks: medium=$medium notAdmin=$notAdmin started=$started answered=$answered"
$ok = $medium -and $notAdmin -and $started -and $answered
W "VERDICT: $(if ($ok) { 'NO-PROMPT-PATH-WORKS' } else { 'NOT-PROVEN' })"
