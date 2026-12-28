# Build REDLINE's own frame limiter DLL on a Windows machine with Visual Studio's C++ tools.
#
# This is the half that goes inside the game: the helper injects it, and it holds the game's present calls at the
# cap. It is a separate binary from redline-fpscap.exe so a fault in one cannot take the other down, and so the
# helper can refuse to inject at all on a machine where the DLL is missing.
#
#   powershell -ExecutionPolicy Bypass -File build-hook.ps1 -Out redline-fpscap-hook.dll
param(
    [string]$Out = "redline-fpscap-hook.dll"
)

$ErrorActionPreference = "Stop"

$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (-not (Test-Path $vswhere)) { throw "vswhere not found: no Visual Studio on this machine" }
$vsPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vsPath) { throw "no Visual Studio installation with the C++ x64 tools" }

$vcvars = Join-Path $vsPath "VC\Auxiliary\Build\vcvars64.bat"
if (-not (Test-Path $vcvars)) { throw "vcvars64.bat not found under $vsPath" }

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path $here "limiter\redline-fpscap-hook.cpp"
$outPath = Join-Path $here $Out
$obj = Join-Path $here "redline-fpscap-hook.obj"

# Every path is quoted on its own and none ends in a backslash: a trailing backslash inside quotes is read by cmd
# as escaping the closing quote, which is the mistake that broke the exe's build once already.
$cmd = "call `"$vcvars`" >nul && cl /nologo /std:c++17 /O2 /W4 /permissive- /EHsc /DUNICODE /D_UNICODE /I`"$here`" /LD `"$src`" /Fe:`"$outPath`" /Fo:`"$obj`" psapi.lib d3d11.lib dxgi.lib uuid.lib winmm.lib"
cmd.exe /c $cmd
if ($LASTEXITCODE -ne 0) { throw "cl.exe failed with exit code $LASTEXITCODE" }
if (-not (Test-Path $outPath)) { throw "the build reported success but $outPath is not there" }

$size = (Get-Item $outPath).Length
$sha = (Get-FileHash -Algorithm SHA256 $outPath).Hash.ToLower()
Write-Host "built $outPath ($size bytes)"
Write-Host "sha256 $sha"
