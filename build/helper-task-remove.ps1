# Removes the REDLINE privileged helper task and its configuration. Run by the uninstaller.
$ErrorActionPreference = 'Continue'
$dir = Join-Path $env:ProgramData 'REDLINE'
try { Unregister-ScheduledTask -TaskName 'REDLINE Helper' -Confirm:$false -ErrorAction Stop } catch {
  # Not registered, or already gone: either way there is nothing left to remove.
  Write-Output ('task not removed: ' + $_.Exception.Message)
}
$gone = -not (Get-ScheduledTask -TaskName 'REDLINE Helper' -ErrorAction SilentlyContinue)
if ($gone) { Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue }
Write-Output ("task gone: $gone")
if (-not $gone) { exit 1 }
