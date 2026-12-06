# Launch the installed app, click through to the Control tab (where the two privileged cards live), optionally press
# the card's own button, and screenshot the result. The app opens on Monitor, so a shot taken without this proves
# nothing about what the cards say - and a shot of the desktop proves even less, which is why this fails loudly when
# no window appears instead of saving a picture of nothing.
param([string]$Shot = 'ui-state', [switch]$ClickApply)
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$cs = @(
  'using System;',
  'using System.Runtime.InteropServices;',
  'public class Win32Click {',
  '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);',
  '  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);',
  '  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, IntPtr e);',
  '  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }',
  '}'
)
Add-Type -TypeDefinition ($cs -join "`n")

# A leftover instance holds the single-instance lock and the next launch exits immediately, which reads as a crash.
Get-Process -Name REDLINE -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
for ($i = 0; $i -lt 30; $i++) {
  if (-not (Get-Process -Name REDLINE -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 500
}
Write-Output "leftover instances cleared after $($i * 0.5)s"

$exe = (Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter 'REDLINE.exe' -ErrorAction SilentlyContinue | Select-Object -First 1)
if (-not $exe) { Write-Output 'FAIL: nothing installed'; exit 1 }
New-Item -ItemType Directory -Force -Path "$env:APPDATA\REDLINE" | Out-Null
'{"seen":true}' | Set-Content "$env:APPDATA\REDLINE\launch.json" -Encoding utf8   # skip the launch film
$p = Start-Process -FilePath $exe.FullName -PassThru

# Wait for a real window rather than for a fixed time: a launch that dies must not be photographed as if it worked.
$h = [IntPtr]::Zero
for ($i = 0; $i -lt 60; $i++) {
  if ($p.HasExited) { break }
  $w = (Get-Process -Name REDLINE -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1)
  if ($w) { $h = $w.MainWindowHandle; break }
  Start-Sleep -Milliseconds 500
}
if ($p.HasExited) { Write-Output "FAIL: the app exited before it showed a window (exit code $($p.ExitCode))"; exit 1 }
if ($h -eq [IntPtr]::Zero) { Write-Output 'FAIL: the app never showed a window'; exit 1 }
Start-Sleep -Seconds 6   # let the load-time helper check finish
Write-Output "window: $h after $($i * 0.5)s, app alive: $(-not $p.HasExited)"

function ClickAt($x, $y) {
  [Win32Click]::SetCursorPos($x, $y) | Out-Null
  [Win32Click]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
  [Win32Click]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
}
$r = New-Object Win32Click+RECT
$null = [Win32Click]::GetWindowRect($h, [ref]$r)
ClickAt ($r.Left + 362) ($r.Top + 26)     # the Control tab
Start-Sleep -Seconds 3
Write-Output "clicked control at $($r.Left + 362),$($r.Top + 26)"
if ($ClickApply) {
  ClickAt ($r.Left + 170) ($r.Top + 178)  # the power-limit Apply button
  Write-Output "clicked apply at $($r.Left + 170),$($r.Top + 178)"
  Start-Sleep -Seconds 15
  Write-Output "app alive after apply: $(-not $p.HasExited)"
}

$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen(0, 0, 0, 0, $bmp.Size)
$bmp.Save("out/$Shot.png", [System.Drawing.Imaging.ImageFormat]::Png)
$ui = 0
for ($px = 0; $px -lt $b.Width; $px += 20) { for ($py = 0; $py -lt $b.Height; $py += 20) { $c = $bmp.GetPixel($px,$py)
  if ([Math]::Abs($c.R - 14) + [Math]::Abs($c.G - 14) + [Math]::Abs($c.B - 16) -gt 12) { $ui++ } } }
$g.Dispose(); $bmp.Dispose()
Write-Output "screen: uiSamples=$ui ($Shot)"
Get-Process -Name REDLINE -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Write-Output 'SHOT-DONE'
