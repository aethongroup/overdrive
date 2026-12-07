# Launch the installed app, click through to the Control tab (where the two privileged cards live), optionally press
# the card's own button, and screenshot the result. The app opens on Monitor, so a shot taken without this proves
# nothing about what the cards say - and a shot of the desktop proves even less, which is why this fails loudly when
# no window appears instead of saving a picture of nothing.
param([string]$Shot = 'ui-state', [switch]$ClickApply, [switch]$ViaExplorer, [switch]$TestGpu, [string]$Out = '')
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

$exe = (Get-ChildItem "$env:ProgramFiles\REDLINE","$env:LOCALAPPDATA\Programs" -Recurse -Filter 'REDLINE.exe' -ErrorAction SilentlyContinue | Select-Object -First 1)
if (-not $exe) { Write-Output 'FAIL: nothing installed'; exit 1 }
# No machine here has an NVIDIA card, so the states where the helper is missing or broken would otherwise never be
# shown. -TestGpu reports a plausible card so those states can be exercised; a real driver always wins, and this is
# recorded in the log so no screenshot taken this way is mistaken for real hardware.
if ($TestGpu) { $env:REDLINE_TEST_GPU_LIMITS = 'NVIDIA GeForce RTX 4070,125,200,160'; Write-Output 'SIMULATED-GPU: on (no real card on this machine)' }
else { Remove-Item Env:REDLINE_TEST_GPU_LIMITS -ErrorAction SilentlyContinue; Write-Output 'SIMULATED-GPU: off' }
New-Item -ItemType Directory -Force -Path "$env:APPDATA\REDLINE" | Out-Null
'{"seen":true}' | Set-Content "$env:APPDATA\REDLINE\launch.json" -Encoding utf8   # skip the launch film
if ($ViaExplorer) {
  # Launched by the shell, which is how a user starts it from the Start menu: the new process carries the shell's
  # token, not this script's elevated one.
  Start-Process -FilePath "$env:WINDIR\explorer.exe" -ArgumentList "`"$($exe.FullName)`"" | Out-Null
  $p = $null
  for ($i = 0; $i -lt 40; $i++) {
    $p = Get-Process -Name REDLINE -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($p) { break }
    Start-Sleep -Milliseconds 500
  }
  if (-not $p) { Write-Output 'FAIL: the shell did not start the app'; exit 1 }
} else {
  $p = Start-Process -FilePath $exe.FullName -PassThru
}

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
$rid = [Tok]::Integrity($p.Id)
Write-Output "app integrity: $(Name $rid) (pid $($p.Id))"
if ($Out -ne '') { "app integrity: $(Name $rid) (pid $($p.Id))" | Out-File -FilePath $Out -Append -Encoding utf8 }

# The app's own integrity, read from its token: the last sub-authority of the mandatory label SID is the level
# (4096 low, 8192 medium, 12288 high, 16384 system). This is the fact that decides whether an elevation was needed.
$tok = @(
  'using System;',
  'using System.Runtime.InteropServices;',
  'public class Tok {',
  '  [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr OpenProcess(uint a, bool i, int p);',
  '  [DllImport("advapi32.dll", SetLastError=true)] public static extern bool OpenProcessToken(IntPtr p, uint a, out IntPtr t);',
  '  [DllImport("advapi32.dll", SetLastError=true)] public static extern bool GetTokenInformation(IntPtr t, int c, IntPtr i, int l, out int r);',
  '  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);',
  '  public static int Integrity(int pid) {',
  '    IntPtr ph = OpenProcess(0x0400, false, pid); if (ph == IntPtr.Zero) return -1;',
  '    IntPtr t; if (!OpenProcessToken(ph, 0x0008, out t)) { CloseHandle(ph); return -1; }',
  '    int len; GetTokenInformation(t, 25, IntPtr.Zero, 0, out len);',
  '    IntPtr buf = Marshal.AllocHGlobal(len); int rid = -1;',
  '    if (GetTokenInformation(t, 25, buf, len, out len)) {',
  '      IntPtr sid = Marshal.ReadIntPtr(buf); int n = Marshal.ReadByte(sid, 1);',
  '      rid = Marshal.ReadInt32(sid, 8 + 4 * (n - 1));',
  '    }',
  '    Marshal.FreeHGlobal(buf); CloseHandle(t); CloseHandle(ph); return rid;',
  '  }',
  '}'
)
try { Add-Type -TypeDefinition ($tok -join "`n") -ErrorAction Stop }
catch { Write-Output "ADDTYPE-ERROR: $($_.Exception.Message)" }
function Name($rid) {
  switch ($rid) { 4096 { 'Low (4096)' } 8192 { 'Medium (8192)' } 12288 { 'High (12288)' } 16384 { 'System (16384)' } default { "unknown ($rid)" } }
}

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
