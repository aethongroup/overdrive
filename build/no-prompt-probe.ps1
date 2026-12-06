# Does a privileged action need a second elevation prompt?
#
# The claim: the installer elevates once, registers the helper task, and from then on the app starts the helper and uses
# it without the user seeing another UAC dialog. A prompt at install is expected; one at first use is not.
#
# What is measured here: the app is launched the way a normal app is launched - by the shell, so it carries the shell's
# own token rather than an elevated one - then its integrity level is read from its token, the Control tab's Apply
# button is pressed, and the helper's own log is read for the call. If the app at that integrity starts the task and
# gets served, nothing in the path needed elevation, so nothing could have prompted.
#
# What this machine cannot answer, recorded rather than glossed over: the runner's UAC policy elevates administrators
# without any prompt (ConsentPromptBehaviorAdmin 0), so "no prompt appeared" here would be true even if a prompt were
# required. The prompt question itself needs a real PC with default UAC.
param([string]$Out = 'out/no-prompt.txt')

function Level {
  $g = (whoami /groups 2>&1) -join "`n"
  if ($g -match 'S-1-16-16384') { return 'System (16384)' }
  if ($g -match 'S-1-16-12288') { return 'High (12288)' }
  if ($g -match 'S-1-16-8192') { return 'Medium (8192)' }
  if ($g -match 'S-1-16-4096') { return 'Low (4096)' }
  return 'unknown'
}
function W($s) { "$s" | Tee-Object -FilePath $Out -Append }

W "=== who this is ==="
W "user: $env:USERDOMAIN\$env:USERNAME  shell integrity: $(Level)"
$adm = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
W "shell is elevated administrator: $adm"

W "=== UAC policy, because 'no prompt appeared' means nothing if prompts are switched off ==="
$p = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' -ErrorAction SilentlyContinue
W "EnableLUA: $($p.EnableLUA)  ConsentPromptBehaviorAdmin: $($p.ConsentPromptBehaviorAdmin)  PromptOnSecureDesktop: $($p.PromptOnSecureDesktop)"

W "=== the task the installer registered ==="
$t = Get-ScheduledTask -TaskName 'REDLINE Helper' -ErrorAction SilentlyContinue
if (-not $t) { W 'FAIL: no helper task to test'; exit 1 }
W "runLevel: $($t.Principal.RunLevel)  user: $($t.Principal.UserId)  triggers: $($t.Triggers.Count)  state: $($t.State)"

# Clear the helper's log so the only 'call' line in it afterwards is the one this measurement caused.
$log = Join-Path $env:ProgramData 'REDLINE\helper.log'
if (Test-Path $log) { Move-Item $log "$log.before" -Force -ErrorAction SilentlyContinue }

W "=== the app, launched by the shell, presses Apply ==="
& ./build/ui-probe.ps1 -Shot 'no-prompt-medium' -ClickApply -ViaExplorer -Out $Out 2>&1 | ForEach-Object { W $_ }

W "=== what the helper recorded ==="
if (Test-Path $log) { Get-Content $log | ForEach-Object { W "helper.log: $_" } } else { W 'helper.log: absent' }
$lines = @(if (Test-Path $log) { Get-Content $log })
$started = [bool]($lines -match '"event":"start"')
$elevatedHelper = [bool]($lines -match '"event":"start".*"elevated":true')
$served = [bool]($lines -match '"event":"call".*REDLINE\.exe')
$appIntegrity = (Get-Content $Out | Select-String -Pattern 'app integrity:' | Select-Object -Last 1)
W "checks: helperStarted=$started helperElevated=$elevatedHelper appServed=$served ($appIntegrity)"
$ok = $started -and $elevatedHelper -and $served
W "VERDICT: $(if ($ok) { 'PRIVILEGED-PATH-NEEDS-NO-ELEVATION' } else { 'NOT-PROVEN' })"
