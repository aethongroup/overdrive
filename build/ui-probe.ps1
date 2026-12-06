# Launch the installed app, click through to the Control tab (where the two privileged cards live) and screenshot it.
# The app opens on Monitor, so a screenshot taken without this proves nothing about what the cards say.
param([string]$Shot = 'ui-state', [int]$WaitSeconds = 14, [switch]$ClickApply)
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
$exe = (Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter 'REDLINE.exe' -ErrorAction SilentlyContinue | Select-Object -First 1)
if (-not $exe) { Write-Output 'NOT-VERIFIED: nothing installed'; exit 1 }
New-Item -ItemType Directory -Force -Path "$env:APPDATA\REDLINE" | Out-Null
'{"seen":true}' | Set-Content "$env:APPDATA\REDLINE\launch.json" -Encoding utf8   # skip the launch film
$p = Start-Process -FilePath $exe.FullName -PassThru
Start-Sleep -Seconds $WaitSeconds
Write-Output "app alive: $(-not $p.HasExited)"
$h = (Get-Process -Name REDLINE -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle
if ($h -ne 0) {
  $r = New-Object Win32Click+RECT
  $null = [Win32Click]::GetWindowRect($h, [ref]$r)
  $x = $r.Left + 362; $y = $r.Top + 26
  Write-Output "window rect: $($r.Left),$($r.Top) click: $x,$y"
  [Win32Click]::SetCursorPos($x, $y) | Out-Null
  [Win32Click]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
  [Win32Click]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
  Start-Sleep -Seconds 3
  # With -ClickApply, press the card's own button: some states are only reachable by asking for something, because
  # "installed and starts on demand" is not a failure until the start is actually attempted.
  if ($ClickApply) {
    $ax = $r.Left + 170; $ay = $r.Top + 178
    [Win32Click]::SetCursorPos($ax, $ay) | Out-Null
    [Win32Click]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
    [Win32Click]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
    Write-Output "clicked apply at $ax,$ay"
    Start-Sleep -Seconds 12
  }
} else { Write-Output 'NOT-VERIFIED: no window to click' }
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
