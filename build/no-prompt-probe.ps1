# Does a privileged action need a second elevation prompt?
#
# The claim to test: the installer elevates once, registers the helper task, and from then on the app can start the
# helper and talk to it without the user ever seeing another UAC prompt. A UAC prompt at install is expected; one at
# first use is not.
#
# The probe measures the only thing that decides it: whether a process WITHOUT an elevated token can start the task and
# get an answer on the pipe. If it can, nothing needed elevation, so nothing could have prompted. If a prompt were
# required, a restricted-token process could not answer it, and the bounded wait here would fail instead of passing.
param([switch]$Child, [string]$Out = 'out/no-prompt.txt')

function Level {
  # The mandatory label is what integrity level the token actually carries, which is the fact that matters.
  $m = (whoami /groups 2>&1 | Select-String -Pattern 'Mandatory Label' | Select-Object -First 1)
  if ($m) { ($m.ToString() -split '\s{2,}')[-1].Trim() } else { 'unknown' }
}

function W($s) {
  $line = "$s"
  Write-Output $line
  $line | Out-File -FilePath $Out -Append -Encoding utf8
}

if ($Child) {
  # Running at a restricted token: the equivalent of the app's own asInvoker process on a normal desktop.
  W "child integrity: $(Level)"
  $sw = [Diagnostics.Stopwatch]::StartNew()
  & schtasks /run /tn 'REDLINE Helper' 2>&1 | ForEach-Object { W "schtasks: $_" }
  W "schtasks exit: $LASTEXITCODE after $([int]$sw.Elapsed.TotalSeconds)s"
  $probe = Join-Path (Get-Location) 'out/pipe-probe.js'
  node $probe 2>&1 | ForEach-Object { W "pipe: $_" }
  W "node exit: $LASTEXITCODE"
  exit 0
}

W "=== who this is ==="
W "user: $env:USERDOMAIN\$env:USERNAME  shell integrity: $(Level)"
$adm = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
W "shell is elevated administrator: $adm"

W "=== UAC policy, because 'no prompt appeared' means nothing if UAC is off ==="
$p = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' -ErrorAction SilentlyContinue
W "EnableLUA: $($p.EnableLUA)  ConsentPromptBehaviorAdmin: $($p.ConsentPromptBehaviorAdmin)  PromptOnSecureDesktop: $($p.PromptOnSecureDesktop)"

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

W "=== a restricted-token process tries the whole path ==="
# /trustlevel:0x20000 drops to a restricted token with no prompt, which is the non-elevated case. runas cannot show a
# UAC dialog for this, so if the helper needed one the child could not get it and the probe would fail loudly.
& runas /trustlevel:0x20000 "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$((Get-Location).Path)\build\no-prompt-probe.ps1`" -Child -Out `"$((Get-Location).Path)\$Out`"" 2>&1 | ForEach-Object { W "runas: $_" }
Start-Sleep -Seconds 20

W "=== what the helper itself recorded ==="
$log = Join-Path $env:ProgramData 'REDLINE\helper.log'
if (Test-Path $log) { Get-Content $log -Tail 6 | ForEach-Object { W "helper.log: $_" } } else { W 'helper.log: absent' }
$child = Get-Content $Out | Select-String -Pattern 'child integrity|schtasks exit|pipe:|RESULT'
W "=== child said ==="
$child | ForEach-Object { W $_ }
$ok = ($child -match 'RESULT' -match 'no-driver|ok') -and ($child -match 'Medium Mandatory Level')
W "VERDICT: $(if ($ok) { 'NO-PROMPT-PATH-WORKS' } else { 'NOT-PROVEN' })"
