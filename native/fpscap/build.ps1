# Build REDLINE's frame cap helper on a Windows machine with Visual Studio's C++ tools.
#
# Nothing links against nvapi64.lib: the helper resolves every NVAPI entry point at run time through
# nvapi_QueryInterface, so a machine with no NVIDIA driver gets a JSON refusal instead of a missing-DLL dialog.
# That is why this build needs no NVIDIA SDK and no import library, only the compiler.
#
#   powershell -ExecutionPolicy Bypass -File build.ps1 -Out redline-fpscap.exe
param(
    [string]$Out = "redline-fpscap.exe"
)

$ErrorActionPreference = "Stop"

# Find the compiler that ships with the Windows runner's Visual Studio image.
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (-not (Test-Path $vswhere)) { throw "vswhere not found: no Visual Studio on this machine" }
$vsPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vsPath) { throw "no Visual Studio installation with the C++ x64 tools" }

$vcvars = Join-Path $vsPath "VC\Auxiliary\Build\vcvars64.bat"
if (-not (Test-Path $vcvars)) { throw "vcvars64.bat not found under $vsPath" }

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path $here "fpscap.cpp"
$outPath = Join-Path $here $Out

# cl.exe runs inside the vcvars environment; /permissive- keeps the C++ honest, /W4 makes warnings visible.
$cmd = "call `"$vcvars`" >nul && cl /nologo /std:c++17 /O2 /W4 /permissive- /EHsc /DUNICODE /D_UNICODE `"$src`" /Fe:`"$outPath`" /Fo:`"$here\`" /link /SUBSYSTEM:CONSOLE"
cmd.exe /c $cmd
if ($LASTEXITCODE -ne 0) { throw "cl.exe failed with exit code $LASTEXITCODE" }
if (-not (Test-Path $outPath)) { throw "the build reported success but $outPath is not there" }

$size = (Get-Item $outPath).Length
$sha = (Get-FileHash -Algorithm SHA256 $outPath).Hash.ToLower()
Write-Host "built $outPath ($size bytes)"
Write-Host "sha256 $sha"

# The one thing this build can check on a machine with no NVIDIA GPU: that the program starts, finds no driver,
# and says so in JSON rather than crashing or showing a control that is not backed by anything.
Write-Host "--- probe on this machine ---"
& $outPath probe
Write-Host "probe exit code: $LASTEXITCODE"
